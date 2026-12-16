// Начало дня и отчёт за день (этап 2 плана офиса).
//
// Человек нажимает «Начать день» и «Закончить день» (на главной Blocko и в офисе). День считается
// отдельно в каждом проекте: запись boards/{id}/days/{uid}_{ГГГГ-ММ-ДД} (местная дата человека).
// При уходе — короткий отчёт: что сделано (заполняется задачами, которые он сегодня перенёс в «Готово»),
// что дальше, что мешает. Отчёт можно пропустить.
// Руководитель (владелец проекта) видит окно «Команда»: кто сейчас в работе, над чем, сколько задач
// закрыл сегодня, и отчёты по дням и по людям. Если включит — отчёты приходят ему в Telegram
// (сервер: worker/src/workday.js).
//
// Один файл на сайте (window.BlockoWorkday) и в тестах Node (tests/workday.test.js).
// Кнопки на страницах: любой элемент с data-workday-entry открывает окно дня
// (data-workday-board="id" — сразу этот проект), [data-workday-label] внутри — подпись кнопки.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) {
    root.BlockoWorkday = api;
    if (typeof api.boot === 'function') api.boot(root);
  }
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const MIN = 60 * 1000;
  const ONLINE_MS = 3.5 * MIN; // запись присутствия свежая (как в чате и офисе)
  const LIM = { done: 3000, next: 1500, blockers: 1500 };
  const DONE_RE = /готов|done|заверш|выполн|closed|закрыт|complete/i;
  const MAX_BOARDS = 20;
  const pad = (n) => String(n).padStart(2, '0');

  // ---------- расчёты ----------
  /** Местная дата «ГГГГ-ММ-ДД» */
  function dayKey(d = new Date()) {
    const x = d instanceof Date ? d : new Date(d);
    return `${x.getFullYear()}-${pad(x.getMonth() + 1)}-${pad(x.getDate())}`;
  }
  const docId = (uid, key) => `${uid}_${key}`;
  /** Полночь местного дня key, мс */
  function dayStart(key) {
    const [y, m, d] = String(key).split('-').map(Number);
    return new Date(y, m - 1, d).getTime();
  }
  function shiftKey(key, days) {
    const [y, m, d] = String(key).split('-').map(Number);
    return dayKey(new Date(y, m - 1, d + days));
  }
  const hm = (ms) => { const d = new Date(ms); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
  /** «8 ч 5 мин», «45 мин» */
  function durationText(ms) {
    const min = Math.max(0, Math.round(ms / MIN));
    const h = Math.floor(min / 60), m = min % 60;
    if (!h) return `${m} мин`;
    return m ? `${h} ч ${m} мин` : `${h} ч`;
  }
  const MONTHS = ['января', 'февраля', 'марта', 'апреля', 'мая', 'июня', 'июля', 'августа', 'сентября', 'октября', 'ноября', 'декабря'];
  const WEEK = ['воскресенье', 'понедельник', 'вторник', 'среда', 'четверг', 'пятница', 'суббота'];
  function keyText(key, today = dayKey()) {
    if (key === today) return 'Сегодня';
    if (key === shiftKey(today, -1)) return 'Вчера';
    const d = new Date(dayStart(key));
    return `${d.getDate()} ${MONTHS[d.getMonth()]}, ${WEEK[d.getDay()]}`;
  }

  /** none — день не начат, on — идёт, ended — закончен */
  function dayState(day) {
    if (!day || !(Number(day.startAt) > 0)) return 'none';
    return Number(day.endAt) > 0 ? 'ended' : 'on';
  }
  /** Сколько длится (длился) день, мс */
  function worked(day, now = Date.now()) {
    const s = Number(day && day.startAt) || 0;
    if (!s) return 0;
    const e = Number(day.endAt) || now;
    return Math.max(0, e - s);
  }

  /** Названия колонок «Готово»: последняя колонка вкладки (если колонок больше одной) или по названию */
  function doneNames(columns) {
    const list = Array.isArray(columns) ? columns : [];
    const bySpace = new Map();
    for (const c of list) {
      const s = (c && c.spaceId) || 'default';
      if (!bySpace.has(s)) bySpace.set(s, []);
      bySpace.get(s).push(c);
    }
    const out = new Set();
    for (const same of bySpace.values()) {
      same.forEach((c, i) => {
        if ((same.length > 1 && i === same.length - 1) || DONE_RE.test(c.name || '')) out.add(String(c.name || ''));
      });
    }
    return out;
  }

  /**
   * Задачи, которые человек uid с момента since перенёс в «Готово» и которые там и остались.
   * Смотрим историю карточки (board.html пишет history: kind 'move', by, at, from, to).
   */
  function doneToday(cards, columns, uid, since) {
    const names = doneNames(columns);
    const out = [];
    for (const c of cards || []) {
      if (!c || c.archived || !Array.isArray(c.history)) continue;
      let last = null;
      for (const e of c.history) if (e && e.kind === 'move' && (!last || Number(e.at) >= Number(last.at))) last = e;
      if (!last || Number(last.at) < since || !last.by || last.by.id !== uid) continue;
      if (!(names.has(String(last.to)) || DONE_RE.test(String(last.to || '')))) continue;
      out.push({ id: String(c.id), title: String(c.title || 'Без названия').replace(/\s+/g, ' ').slice(0, 140), at: Number(last.at) });
    }
    return out.sort((a, b) => a.at - b.at);
  }
  const reportDraft = (list) => (list || []).map((c) => `• ${c.title}`).join('\n');
  function cleanReport(r) {
    const o = r || {};
    const t = (v, n) => String(v == null ? '' : v).replace(/\r/g, '').trim().slice(0, n);
    return { done: t(o.done, LIM.done), next: t(o.next, LIM.next), blockers: t(o.blockers, LIM.blockers) };
  }
  const isEmptyReport = (r) => !r || (!r.done && !r.next && !r.blockers);

  /** Состав проекта: владелец и участники, без повторов */
  function teamOf(board) {
    const b = board || {};
    return [...new Set([b.owner, ...(b.members || [])].filter((x) => typeof x === 'string' && x))];
  }
  const nameOf = (board, uid) => {
    const u = board && board.users && board.users[uid];
    return (u && u.name) || 'Участник';
  };

  /** Строки экрана руководителя: в работе → закончили → не начинали, внутри по имени */
  function teamRows({ board, days, presence, cards, now = Date.now() }) {
    const since = dayStart(dayKey(new Date(now)));
    const order = { on: 0, ended: 1, none: 2 };
    return teamOf(board).map((uid) => {
      const day = (days || {})[uid] || null;
      const p = (presence || {})[uid] || {};
      const online = now - (Number(p.lastActive) || 0) < ONLINE_MS;
      return {
        uid,
        name: nameOf(board, uid),
        state: dayState(day),
        day,
        online,
        task: online ? String(p.cardTitle || '').slice(0, 120) : '',
        closed: doneToday(cards, board && board.columns, uid, since).length,
      };
    }).sort((a, b) => order[a.state] - order[b.state] || String(a.name).localeCompare(String(b.name), 'ru'));
  }

  const api = {
    dayKey, docId, dayStart, shiftKey, hm, durationText, keyText, dayState, worked,
    doneNames, doneToday, reportDraft, cleanReport, isEmptyReport, teamOf, teamRows,
  };

  // ---------- браузер ----------
  let G = null;
  let myId = null;
  let boardsCache = null; // { at, list: [{ id, data }] }
  const todays = new Map(); // boardId → запись дня сегодня (или null)
  const fs = () => (G && G.firebase && G.firebase.firestore ? G.firebase.firestore() : null);
  const esc = (s) => (G && G.BlockoSec ? G.BlockoSec.esc(s) : String(s == null ? '' : s).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`));
  const boardRef = (id) => fs().collection('boards').doc(id);
  const toast = (t) => (G && G.BlockoStatus ? G.BlockoStatus.toast(t) : G && G.alert(t));
  const WT = () => (G && G.BlockoWorktime) || null;
  /** Часы дня без обеда и перерывов (worktime.js), если он подключён */
  const wms = (day, now = Date.now()) => (WT() ? WT().workMs(day, now) : worked(day, now));

  async function myBoards(force) {
    if (!myId || !fs()) return [];
    if (!force && boardsCache && Date.now() - boardsCache.at < 60 * 1000) return boardsCache.list;
    const snap = await fs().collection('boards').where('members', 'array-contains', myId).get();
    const list = snap.docs.map((d) => ({ id: d.id, data: d.data() }))
      .sort((a, b) => String(a.data.title || '').localeCompare(String(b.data.title || ''), 'ru'))
      .slice(0, MAX_BOARDS);
    boardsCache = { at: Date.now(), list };
    return list;
  }
  async function getDay(boardId, key = dayKey()) {
    const snap = await boardRef(boardId).collection('days').doc(docId(myId, key)).get();
    const d = snap.exists ? snap.data() : null;
    if (key === dayKey()) todays.set(boardId, d);
    return d;
  }
  async function loadTodays() {
    const list = await myBoards();
    await Promise.all(list.map((b) => getDay(b.id).catch(() => null)));
    return list;
  }

  async function start(boardId) {
    const key = dayKey();
    const now = Date.now();
    const ref = boardRef(boardId).collection('days').doc(docId(myId, key));
    const old = await getDay(boardId, key).catch(() => null);
    // Вернулся после «Закончить день» — день продолжается с прежним началом
    const doc = old && Number(old.startAt) > 0
      ? { ...old, endAt: 0, updatedAt: now }
      : { uid: myId, date: key, startAt: now, endAt: 0, updatedAt: now };
    // Вернулся позже: время между «Закончить» и «Продолжить» — не работа, а перерыв
    if (old && Number(old.endAt) > 0 && now > Number(old.endAt)) {
      doc.breaks = [...(Array.isArray(old.breaks) ? old.breaks : []), { kind: 'break', from: Number(old.endAt), to: now }].slice(-30);
    }
    doc.lastSeenAt = now;
    delete doc.tgAt;
    await ref.set(doc, { merge: true });
    todays.set(boardId, { ...(old || {}), ...doc });
    paint();
    lastKind = null; statusChanged(); // начал день, уже стоя на обеде — обед сразу в дне
    return doc;
  }

  async function finish(boardId, report, skipped) {
    const key = dayKey();
    const now = Date.now();
    const r = cleanReport(report);
    const doc = {
      uid: myId, date: key, endAt: now, updatedAt: now, skipped: !!skipped,
      report: skipped ? { done: '', next: '', blockers: '' } : r,
      doneCount: skipped ? 0 : r.done.split('\n').filter((x) => x.trim()).length,
    };
    const old = todays.get(boardId) || await getDay(boardId, key).catch(() => null);
    if (!old || !(Number(old.startAt) > 0)) doc.startAt = now; // закончил, не начав: день нулевой длины
    if (old && WT()) { const br = WT().closeBreak(old, now); if (br) doc.breaks = br; } // обед или перерыв кончается вместе с днём
    doc.lastSeenAt = now;
    await boardRef(boardId).collection('days').doc(docId(myId, key)).set(doc, { merge: true });
    todays.set(boardId, { ...(old || {}), ...doc });
    paint();
    // Руководителю в Telegram, если он включил (сервер проверит сам). Ошибка тут не мешает.
    if (G.BlockoAPI) G.BlockoAPI.call('dayReportSend', { boardId, date: key }).catch(() => {});
  }

  /** Задачи, которые я сегодня перенёс в «Готово» в этом проекте */
  async function myDoneToday(boardId, board) {
    try {
      const snap = await boardRef(boardId).collection('cards').get();
      const cards = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      return doneToday(cards, board && board.columns, myId, dayStart(dayKey()));
    } catch (e) { return []; }
  }

  // ---------- окна ----------
  const BTN = 'h-11 rounded-2xl font-semibold text-sm px-4';
  function modal(id, title, inner, { wide = false } = {}) {
    const d = G.document;
    const old = d.getElementById(id);
    if (old) old.remove();
    const wrap = d.createElement('div');
    wrap.id = id;
    wrap.className = 'fixed inset-0 z-[2200] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4';
    wrap.innerHTML = `
      <div role="dialog" aria-modal="true" aria-labelledby="${id}T" class="w-full ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'} bg-white dark:bg-gray-900 text-gray-900 dark:text-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 max-h-[90vh] overflow-y-auto">
        <div class="flex items-center justify-between gap-3 mb-3">
          <h2 id="${id}T" class="text-lg font-bold min-w-0 truncate">${esc(title)}</h2>
          <button type="button" data-wd="close" class="w-9 h-9 shrink-0 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 text-xl leading-none" aria-label="Закрыть">×</button>
        </div>
        <div data-wd-body>${inner}</div>
      </div>`;
    d.body.appendChild(wrap);
    const close = () => { wrap.remove(); d.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    d.addEventListener('keydown', onKey);
    wrap.addEventListener('click', (e) => {
      if (e.target === wrap || (e.target.closest && e.target.closest('[data-wd="close"]'))) close();
    });
    return { wrap, body: wrap.querySelector('[data-wd-body]'), close };
  }

  function stateLine(day, now = Date.now()) {
    const st = dayState(day);
    if (st === 'on') return `День идёт с ${hm(day.startAt)}, ${durationText(wms(day, now))}`;
    if (st === 'ended') return `День закончен в ${hm(day.endAt)}, ${durationText(wms(day, now))}`;
    return 'День не начат';
  }

  /** Окно дня: один проект — сразу действие, несколько — список проектов */
  async function openDay(boardId) {
    if (!myId || !fs()) { toast('Войдите в Blocko, чтобы начать день.'); return; }
    let list;
    try { list = await loadTodays(); } catch (e) { toast('Не получилось загрузить проекты. Проверьте интернет.'); return; }
    if (boardId) {
      const b = list.find((x) => x.id === boardId);
      if (b) { list = [b]; await getDay(b.id).catch(() => null); }
    }
    if (!list.length) { toast('Сначала создайте проект или войдите в проект команды.'); return; }
    const rows = list.map((b) => {
      const day = todays.get(b.id) || null;
      const st = dayState(day);
      const lead = b.data.owner === myId;
      const main = st === 'on'
        ? `<button type="button" data-end="${esc(b.id)}" class="${BTN} bg-gray-900 dark:bg-white text-white dark:text-gray-900">Закончить день</button>`
        : `<button type="button" data-start="${esc(b.id)}" class="${BTN} bg-emerald-600 hover:bg-emerald-500 text-white">${st === 'ended' ? 'Продолжить день' : 'Начать день'}</button>`;
      return `<div class="rounded-2xl border border-gray-200 dark:border-gray-800 p-3">
        <div class="flex items-center gap-3">
          <span class="flex-1 min-w-0"><span class="block font-semibold truncate">${esc(b.data.title || 'Проект')}</span>
          <span class="block text-xs text-gray-500 dark:text-gray-400">${esc(stateLine(day))}</span></span>
          ${main}
        </div>
        <div class="mt-2 grid ${lead ? 'grid-cols-2' : 'grid-cols-1'} gap-2">
          ${WT() ? `<button type="button" data-time="${esc(b.id)}" class="h-10 rounded-xl bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-sm font-medium">Рабочее время</button>` : ''}
          ${lead ? `<button type="button" data-team="${esc(b.id)}" class="h-10 rounded-xl bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-sm font-medium">Команда и отчёты</button>` : ''}
        </div>
      </div>`;
    }).join('');
    const m = modal('wdDay', list.length > 1 ? 'Рабочий день' : `Рабочий день: ${list[0].data.title || 'проект'}`, `
      <div class="grid gap-2">${rows}</div>
      <p class="mt-3 text-xs text-gray-500 dark:text-gray-400">День считается отдельно в каждом проекте. Когда заканчиваете, можно оставить короткий отчёт для руководителя.</p>`);
    m.body.addEventListener('click', async (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.start) {
        b.disabled = true;
        try { await start(b.dataset.start); m.close(); toast('День начат. Хорошей работы!'); } catch (err) { b.disabled = false; toast('Не получилось начать день. Попробуйте ещё раз.'); }
      } else if (b.dataset.end) {
        const bd = list.find((x) => x.id === b.dataset.end);
        m.close(); openEnd(bd.id, bd.data);
      } else if (b.dataset.team) {
        m.close(); openTeam(b.dataset.team);
      } else if (b.dataset.time) {
        m.close(); WT().open(b.dataset.time);
      }
    });
  }

  /** Окно «Закончить день» с отчётом */
  async function openEnd(boardId, board) {
    const day = todays.get(boardId) || null;
    const m = modal('wdEnd', 'Закончить день', `<p class="text-sm text-gray-500 dark:text-gray-400">Собираю задачи, которые вы сегодня перенесли в «Готово»…</p>`);
    const list = await myDoneToday(boardId, board);
    if (!m.wrap.isConnected) return;
    const field = (id, label, val, ph, max, rows) => `
      <label class="block mt-3"><span class="block text-sm font-semibold mb-1">${label}</span>
      <textarea id="${id}" maxlength="${max}" rows="${rows}" placeholder="${esc(ph)}" class="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-white/[0.04] border border-gray-200 dark:border-white/[0.08] text-sm outline-none focus:ring-2 focus:ring-blue-500/40">${esc(val)}</textarea></label>`;
    m.body.innerHTML = `
      <p class="text-sm text-gray-500 dark:text-gray-400">${esc(board && board.title ? board.title : 'Проект')} · ${esc(day && day.startAt ? `с ${hm(day.startAt)}, ${durationText(wms(day))}` : 'день не был начат')}</p>
      ${field('wdDone', 'Что сделано', reportDraft(list), list.length ? '' : 'Например: созвонился с клиентом, подготовил смету', LIM.done, Math.min(8, Math.max(3, list.length + 1)))}
      ${list.length ? `<p class="mt-1 text-xs text-gray-500 dark:text-gray-400">Заполнено задачами, перенесёнными сегодня в «Готово»: ${list.length}. Можно дописать или убрать.</p>` : ''}
      ${field('wdNext', 'Что дальше', '', 'Что планируете на завтра', LIM.next, 2)}
      ${field('wdBlock', 'Что мешает', '', 'Если что-то тормозит работу', LIM.blockers, 2)}
      <p id="wdErr" class="hidden mt-2 text-sm text-red-600" role="alert"></p>
      <div class="mt-4 grid gap-2">
        <button type="button" data-act="send" class="${BTN} bg-blue-600 hover:bg-blue-500 text-white">Отправить отчёт и закончить день</button>
        <button type="button" data-act="skip" class="${BTN} bg-gray-100 dark:bg-gray-800">Закончить без отчёта</button>
      </div>
      <p class="mt-3 text-xs text-gray-500 dark:text-gray-400">Отчёт видит руководитель проекта. Коллеги его не видят.</p>`;
    const q = (s) => m.body.querySelector(s);
    m.body.addEventListener('click', async (e) => {
      const b = e.target.closest('button[data-act]');
      if (!b) return;
      const skip = b.dataset.act === 'skip';
      m.body.querySelectorAll('button[data-act]').forEach((x) => { x.disabled = true; });
      try {
        await finish(boardId, { done: q('#wdDone').value, next: q('#wdNext').value, blockers: q('#wdBlock').value }, skip);
        m.close();
        toast(skip ? 'День закончен. Хорошего отдыха!' : 'Отчёт отправлен, день закончен. Хорошего отдыха!');
      } catch (err) {
        m.body.querySelectorAll('button[data-act]').forEach((x) => { x.disabled = false; });
        const el = q('#wdErr'); el.textContent = 'Не получилось сохранить. Проверьте интернет и попробуйте ещё раз.'; el.classList.remove('hidden');
      }
    });
    setTimeout(() => { const t = q('#wdDone'); if (t) t.focus(); }, 0);
  }

  // ---------- окно руководителя «Команда» ----------
  const CHIP = {
    on: 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-400',
    ended: 'bg-blue-500/10 text-blue-700 dark:text-blue-400',
    none: 'bg-gray-500/10 text-gray-500 dark:text-gray-400',
  };
  function chipText(r, now) {
    if (r.state === 'on') return `В работе с ${hm(r.day.startAt)} · ${durationText(wms(r.day, now))}`;
    if (r.state === 'ended') return `Закончил(а) в ${hm(r.day.endAt)} · ${durationText(wms(r.day, now))}`;
    return 'Не начинал(а) день';
  }
  function reportHtml(day) {
    const r = (day && day.report) || {};
    if (day && (day.skipped || isEmptyReport(r))) return '<p class="text-sm text-gray-500 dark:text-gray-400">Без отчёта.</p>';
    const part = (t, v) => (v ? `<p class="mt-1.5 text-xs font-semibold text-gray-500 dark:text-gray-400">${t}</p><p class="text-sm whitespace-pre-line">${esc(v)}</p>` : '');
    return part('Сделано', r.done) + part('Дальше', r.next) + part('Мешает', r.blockers);
  }

  async function openTeam(boardId, tab = 'now') {
    if (!myId || !fs()) return;
    let board;
    try { const s = await boardRef(boardId).get(); board = s.exists ? s.data() : null; } catch (e) { board = null; }
    if (!board) { toast('Проект не найден или нет доступа.'); return; }
    if (board.owner !== myId) { toast('Отчёты команды видит руководитель проекта.'); return; }
    const m = modal('wdTeam', `Команда: ${board.title || 'проект'}`, '', { wide: true });
    const people = teamOf(board);
    const st = { tab, key: dayKey(), who: '' };

    const tabs = () => `<div class="flex gap-1.5 mb-3" role="tablist">
      ${[['now', 'Сейчас'], ['reports', 'Отчёты']].map(([k, t]) => `<button type="button" role="tab" aria-selected="${st.tab === k}" data-tab="${k}" class="h-9 px-4 rounded-full text-sm font-medium ${st.tab === k ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800'}">${t}</button>`).join('')}
      ${WT() ? '<button type="button" data-wt class="h-9 px-4 rounded-full text-sm font-medium bg-emerald-600 hover:bg-emerald-500 text-white ml-auto">Рабочее время</button>' : ''}
    </div><div data-pane><p class="text-sm text-gray-500">Загружаю…</p></div>`;

    async function paneNow() {
      const now = Date.now();
      const key = dayKey();
      const [daysSnap, presSnap, cardsSnap] = await Promise.all([
        boardRef(boardId).collection('days').where('date', '==', key).get().catch(() => null),
        boardRef(boardId).collection('presence').get().catch(() => null),
        boardRef(boardId).collection('cards').get().catch(() => null),
      ]);
      const days = {}, presence = {};
      if (daysSnap) daysSnap.docs.forEach((d) => { const x = d.data(); days[x.uid] = x; });
      if (presSnap) presSnap.docs.forEach((d) => { presence[d.id] = d.data(); });
      const cards = cardsSnap ? cardsSnap.docs.map((d) => ({ id: d.id, ...d.data() })) : [];
      const rows = teamRows({ board, days, presence, cards, now });
      const working = rows.filter((r) => r.state === 'on').length;
      const closed = rows.reduce((a, r) => a + r.closed, 0);
      const BS = G.BlockoStatus;
      return `
        <div class="grid grid-cols-3 gap-2 mb-3 text-center">
          <div class="rounded-2xl bg-emerald-500/10 p-3"><div class="text-2xl font-bold tabular-nums">${working}</div><div class="text-xs text-gray-500">в работе</div></div>
          <div class="rounded-2xl bg-blue-500/10 p-3"><div class="text-2xl font-bold tabular-nums">${closed}</div><div class="text-xs text-gray-500">задач закрыто сегодня</div></div>
          <div class="rounded-2xl bg-gray-500/10 p-3"><div class="text-2xl font-bold tabular-nums">${rows.length}</div><div class="text-xs text-gray-500">в команде</div></div>
        </div>
        <div class="grid gap-2">${rows.map((r) => {
          const badge = BS ? BS.badge(BS.get(r.uid), null, now) : '';
          const doing = r.task ? `Сейчас: ${r.task}` : (r.online ? 'В сети' : 'Не в сети');
          return `<div class="rounded-2xl border border-gray-200 dark:border-gray-800 p-3">
            <div class="flex items-center gap-2 flex-wrap">
              <span class="font-semibold">${esc(r.name)}</span>${badge ? `<span class="text-xs text-gray-500">${esc(badge)}</span>` : ''}
              <span class="ml-auto text-xs font-medium rounded-full px-2.5 py-1 ${CHIP[r.state]}">${esc(chipText(r, now))}</span>
            </div>
            <div class="mt-1 text-sm text-gray-500 dark:text-gray-400 flex flex-wrap gap-x-3"><span class="truncate max-w-full">${esc(doing)}</span><span>Закрыто сегодня: ${r.closed}</span></div>
          </div>`;
        }).join('')}</div>
        <p class="mt-3 text-xs text-gray-500 dark:text-gray-400">«Закрыто сегодня» — задачи, которые человек сегодня перенёс в «Готово». «Сейчас» — задача, открытая у него на доске.</p>`;
    }

    async function paneReports() {
      const head = `
        <label class="flex items-center gap-3 rounded-2xl border border-gray-200 dark:border-gray-800 p-3 mb-3 cursor-pointer">
          <input type="checkbox" data-tg ${board.dayReportsTg === true ? 'checked' : ''} class="w-5 h-5 accent-blue-600" />
          <span class="flex-1 text-sm"><span class="block font-medium">Присылать отчёты мне в Telegram</span><span class="block text-xs text-gray-500">Telegram подключается в профиле Blocko, в блоке напоминаний.</span></span>
        </label>
        <div class="flex items-center gap-2 mb-3 flex-wrap">
          <select data-who class="h-10 px-3 rounded-xl bg-gray-100 dark:bg-gray-800 text-sm">
            <option value="">Все за день</option>
            ${people.map((u) => `<option value="${esc(u)}" ${st.who === u ? 'selected' : ''}>${esc(nameOf(board, u))}: 14 дней</option>`).join('')}
          </select>
          ${st.who ? '' : `<span class="flex items-center gap-1 ml-auto">
            <button type="button" data-shift="-1" class="w-10 h-10 rounded-xl bg-gray-100 dark:bg-gray-800" aria-label="Предыдущий день">‹</button>
            <span class="min-w-[9rem] text-center text-sm font-semibold">${esc(keyText(st.key))}</span>
            <button type="button" data-shift="1" class="w-10 h-10 rounded-xl bg-gray-100 dark:bg-gray-800 disabled:opacity-40" aria-label="Следующий день" ${st.key >= dayKey() ? 'disabled' : ''}>›</button>
          </span>`}
        </div>`;
      const card = (title, day) => `<div class="rounded-2xl border border-gray-200 dark:border-gray-800 p-3">
        <div class="flex items-center gap-2 flex-wrap"><span class="font-semibold">${esc(title)}</span>
        <span class="ml-auto text-xs text-gray-500">${esc(day.startAt ? `${hm(day.startAt)}–${day.endAt ? hm(day.endAt) : 'идёт'} · ${durationText(wms(day))}` : '')}</span></div>
        ${day.endAt ? reportHtml(day) : '<p class="text-sm text-gray-500 dark:text-gray-400">День ещё идёт, отчёт будет вечером.</p>'}
      </div>`;
      if (st.who) {
        const keys = Array.from({ length: 14 }, (_, i) => shiftKey(dayKey(), -i));
        const docs = await Promise.all(keys.map((k) => boardRef(boardId).collection('days').doc(docId(st.who, k)).get().then((s) => (s.exists ? s.data() : null)).catch(() => null)));
        const got = keys.map((k, i) => [k, docs[i]]).filter(([, d]) => d);
        const total = got.reduce((a, [, d]) => a + (d.endAt ? wms(d) : 0), 0);
        return head + (got.length
          ? `<p class="mb-2 text-sm text-gray-500 dark:text-gray-400">Рабочих дней: ${got.length}, всего ${durationText(total)} (без текущего дня).</p><div class="grid gap-2">${got.map(([k, d]) => card(keyText(k), d)).join('')}</div>`
          : '<p class="text-sm text-gray-500">За 14 дней записей нет.</p>');
      }
      const snap = await boardRef(boardId).collection('days').where('date', '==', st.key).get();
      const days = snap.docs.map((d) => d.data()).filter((d) => people.includes(d.uid));
      const has = new Set(days.map((d) => d.uid));
      const missing = people.filter((u) => !has.has(u)).map((u) => nameOf(board, u));
      days.sort((a, b) => nameOf(board, a.uid).localeCompare(nameOf(board, b.uid), 'ru'));
      return head + (days.length ? `<div class="grid gap-2">${days.map((d) => card(nameOf(board, d.uid), d)).join('')}</div>` : '<p class="text-sm text-gray-500">В этот день никто не отмечал начало дня.</p>')
        + (missing.length && days.length ? `<p class="mt-3 text-xs text-gray-500 dark:text-gray-400">Не отмечали день: ${esc(missing.join(', '))}.</p>` : '');
    }

    async function render() {
      m.body.innerHTML = tabs();
      const pane = m.body.querySelector('[data-pane]');
      try { pane.innerHTML = st.tab === 'now' ? await paneNow() : await paneReports(); } catch (e) { pane.innerHTML = '<p class="text-sm text-red-600">Не получилось загрузить. Проверьте интернет и откройте окно ещё раз.</p>'; }
    }
    m.body.addEventListener('click', (e) => {
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.tab) { st.tab = b.dataset.tab; render(); }
      if (b.hasAttribute('data-wt')) { m.close(); WT().open(boardId, { view: 'team' }); }
      if (b.dataset.shift) { st.key = shiftKey(st.key, Number(b.dataset.shift)); if (st.key > dayKey()) st.key = dayKey(); render(); }
    });
    m.body.addEventListener('change', async (e) => {
      if (e.target.matches('[data-who]')) { st.who = e.target.value; render(); }
      if (e.target.matches('[data-tg]')) {
        const on = e.target.checked;
        try {
          await boardRef(boardId).update({ dayReportsTg: on });
          board.dayReportsTg = on;
          toast(on ? 'Отчёты команды будут приходить вам в Telegram.' : 'Отчёты в Telegram выключены.');
        } catch (err) { e.target.checked = !on; toast('Не получилось сохранить настройку.'); }
      }
    });
    render();
  }

  // ---------- кнопки на страницах ----------
  function paint() {
    if (!G) return;
    const now = Date.now();
    G.document.querySelectorAll('[data-workday-entry]').forEach((el) => {
      const only = el.dataset.workdayBoard || '';
      const days = only ? [todays.get(only) || null] : [...todays.values()];
      const on = days.filter((d) => dayState(d) === 'on');
      const label = el.querySelector('[data-workday-label]');
      const text = on.length ? 'Закончить день' : 'Начать день';
      if (label) label.textContent = text;
      el.dataset.workdayOn = on.length ? '1' : '';
      el.title = on.length ? `${text}. ${stateLine(on[0], now)}` : text;
      el.setAttribute('aria-label', el.title);
    });
  }

  // ---------- учёт времени (этап 3): последняя активность, перерывы, забытые дни ----------
  const onBoards = () => [...todays.entries()].filter(([, d]) => dayState(d) === 'on' && d.date === dayKey()).map(([id, d]) => [id, d]);
  async function patchDay(boardId, day, patch) {
    await boardRef(boardId).collection('days').doc(docId(myId, day.date)).set({ ...patch, updatedAt: Date.now() }, { merge: true });
    if (day.date === dayKey()) todays.set(boardId, { ...day, ...patch });
  }
  /** Раз в 5 минут, пока вкладка открыта: отметка последней активности — по ней закрывается забытый день */
  let seenAt = 0;
  function heartbeat(force) {
    if (!myId || !fs() || (!force && G.document.hidden)) return;
    const now = Date.now();
    if (!force && now - seenAt < 4.5 * 60 * 1000) return;
    seenAt = now;
    onBoards().forEach(([id, d]) => { patchDay(id, d, { lastSeenAt: now }).catch(() => {}); });
  }
  /** Статус «Обед» или «Перерыв» — в дне открывается перерыв; статус сняли — перерыв закрывается */
  let lastKind = null;
  function statusChanged() {
    const BS = G.BlockoStatus;
    if (!BS || !WT() || !myId) return;
    const v = BS.view(BS.mine(), Date.now());
    const kind = v && (v.kind === 'lunch' || v.kind === 'break') ? v.kind : null;
    if (kind === lastKind) return;
    lastKind = kind;
    const now = Date.now();
    onBoards().forEach(([id, d]) => {
      const breaks = kind ? WT().openBreak(d, kind, now) : WT().closeBreak(d, now);
      if (breaks) patchDay(id, d, { breaks, lastSeenAt: now }).catch(() => {});
    });
  }
  /** Забыли закончить день — закрываем по последней активности с пометкой «закрыт сам» */
  async function closeForgotten(list) {
    if (!WT()) return;
    const closed = [];
    await Promise.all(list.map(async (b) => {
      try {
        const snap = await boardRef(b.id).collection('days').where('uid', '==', myId).where('endAt', '==', 0).get();
        for (const doc of snap.docs) {
          const d = doc.data();
          if (!WT().isForgotten(d)) continue;
          await patchDay(b.id, d, WT().autoClose(d));
          closed.push(b.data.title || 'проект');
        }
      } catch (e) { /* нет сети или доступа — попробуем в следующий раз */ }
    }));
    if (closed.length) toast(`Прошлый рабочий день не был закончен (${[...new Set(closed)].join(', ')}). Он закрыт по последней активности, время можно исправить в «Рабочее время».`);
  }
  async function refresh(boardId) { if (boardId) await getDay(boardId).catch(() => null); paint(); }

  function boot(g) {
    G = g;
    setInterval(() => heartbeat(false), 60 * 1000);
    g.document.addEventListener('visibilitychange', () => { if (g.document.hidden) heartbeat(true); });
    g.addEventListener('pagehide', () => heartbeat(true));
    const hookStatus = () => { if (g.BlockoStatus && g.BlockoStatus.onChange) g.BlockoStatus.onChange(() => statusChanged()); };
    g.document.addEventListener('click', (e) => {
      const el = e.target.closest && e.target.closest('[data-workday-entry]');
      if (el) { e.preventDefault(); openDay(el.dataset.workdayBoard || ''); }
    });
    setInterval(paint, 60 * 1000);
    const go = () => {
      if (!g.firebase || !g.firebase.auth) return;
      g.firebase.auth().onAuthStateChanged(async (u) => {
        myId = u ? u.uid : null;
        boardsCache = null; todays.clear();
        if (!myId) { paint(); return; }
        let list = [];
        try { list = await loadTodays(); } catch (e) { /* без сети — кнопка просто «Начать день» */ }
        paint();
        lastKind = null; statusChanged(); heartbeat(true);
        closeForgotten(list);
        // Ссылка из Telegram «Все отчёты»: index.html?dayReports=<id>
        const want = new URLSearchParams(g.location.search).get('dayReports');
        if (want && /^[A-Za-z0-9_-]{1,128}$/.test(want)) openTeam(want, 'reports');
      });
    };
    if (g.document.readyState === 'loading') g.document.addEventListener('DOMContentLoaded', () => { hookStatus(); go(); }); else { hookStatus(); go(); }
  }

  /** Привязать кнопки к проекту (офис меняет проект без перезагрузки) */
  async function bindBoard(boardId) {
    if (!G) return;
    G.document.querySelectorAll('[data-workday-entry][data-workday-follow]').forEach((el) => { el.dataset.workdayBoard = boardId || ''; });
    if (boardId && myId) await getDay(boardId).catch(() => null);
    paint();
  }

  /** Часы на стене кабинета: тот же учёт дня, что в окне «Рабочий день» */
  function clock(boardId, now = Date.now()) {
    const day = todays.get(boardId) || null;
    const st = dayState(day);
    return st === 'none' ? null : { state: st, ms: wms(day, now) };
  }
  return Object.assign(api, { boot, start, finish, openDay, openEnd, openTeam, paint, bindBoard, refresh, modal, reportHtml, clock, myId: () => myId });
});
