// Статусы и «Не беспокоить».
//
// Свой статус человек ставит сам: «Не беспокоить», «Обед», «Перерыв» или свой текст со смайликом,
// на время («до 14:00», «на час») или пока сам не снимет. Хранится в statuses/{uid}, видят все,
// кто вошёл в Blocko (коллеги в офисе, в чате проекта, в личных сообщениях).
// Авто-статусы считаются по присутствию в проекте: «На созвоне», «Отошёл» (10 минут без мыши
// и клавиатуры), «В работе». «В переговорной» появится вместе с переговорной.
// «Не беспокоить»: звонки не звонят (сервер сразу делает их пропущенными, см. worker/src/dnd.js),
// сообщения приходят без звука. Когда снимаете — показываем, кто звонил.
//
// Один файл на сайте (window.BlockoStatus) и в тестах Node (tests/status.test.js).
// Страница подключает после firebase и config.js; если firebase нет — работают только расчёты.
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) {
    root.BlockoStatus = api;
    if (typeof api.boot === 'function') api.boot(root);
  }
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const MIN = 60 * 1000;
  const IDLE_MS = 10 * MIN; // столько без мыши и клавиатуры — «Отошёл»
  const CALL_FRESH_MS = 2 * MIN; // отметка созвона свежая (как на сервере)
  const ONLINE_MS = 3.5 * MIN; // запись присутствия свежая (как в чате и офисе)
  const KINDS = {
    dnd: { emoji: '⛔', text: 'Не беспокоить' },
    lunch: { emoji: '🍽️', text: 'Обед' },
    break: { emoji: '☕', text: 'Перерыв' },
    custom: { emoji: '', text: '' },
  };
  const AUTO = {
    call: { emoji: '📞', text: 'На созвоне' },
    away: { emoji: '💤', text: 'Отошёл' },
    work: { emoji: '', text: 'В работе' },
  };
  const MONTHS = ['янв', 'фев', 'мар', 'апр', 'мая', 'июн', 'июл', 'авг', 'сен', 'окт', 'ноя', 'дек'];

  const pad = (n) => String(n).padStart(2, '0');
  const hm = (d) => `${pad(d.getHours())}:${pad(d.getMinutes())}`;
  const dayKey = (d) => `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`;

  function active(st, now) {
    if (!st || !Object.prototype.hasOwnProperty.call(KINDS, st.kind)) return false;
    const until = Number(st.until || 0);
    return until === 0 || until > now;
  }
  const isDnd = (st, now) => active(st, now) && st.kind === 'dnd';

  /** Что показать: смайлик и слова статуса, или null, если статуса нет */
  function view(st, now) {
    if (!active(st, now)) return null;
    const base = KINDS[st.kind];
    const emoji = String(st.emoji || '') || base.emoji;
    const text = String(st.text || '').trim() || base.text;
    if (!emoji && !text) return null;
    return { kind: st.kind, emoji, text, until: Number(st.until || 0), dnd: st.kind === 'dnd' };
  }

  /** «до 14:00», «до завтра, 09:05», «до 20 дек, 18:30»; 0 — пусто */
  function untilText(until, now) {
    if (!until) return '';
    const d = new Date(until);
    const n = new Date(now);
    if (dayKey(d) === dayKey(n)) return `до ${hm(d)}`;
    const t = new Date(n.getFullYear(), n.getMonth(), n.getDate() + 1);
    if (dayKey(d) === dayKey(t)) return `до завтра, ${hm(d)}`;
    return `до ${d.getDate()} ${MONTHS[d.getMonth()]}, ${hm(d)}`;
  }

  /** Срок статуса по выбору: '30m', '1h', '2h', 'eod', 'none' или время 'ЧЧ:ММ' (прошло — значит завтра) */
  function untilFor(choice, now) {
    if (choice === '30m') return now + 30 * MIN;
    if (choice === '1h') return now + 60 * MIN;
    if (choice === '2h') return now + 120 * MIN;
    if (choice === 'eod') { const d = new Date(now); return new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 0).getTime(); }
    const m = /^(\d{1,2}):(\d{2})$/.exec(String(choice || ''));
    if (!m) return 0;
    const h = Number(m[1]), mi = Number(m[2]);
    if (h > 23 || mi > 59) return 0;
    const d = new Date(now);
    let t = new Date(d.getFullYear(), d.getMonth(), d.getDate(), h, mi, 0).getTime();
    if (t <= now) t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1, h, mi, 0).getTime();
    return t;
  }

  /** Запись для базы (поля и длины как в правилах); null — записывать нечего */
  function clean(input, now) {
    const s = input || {};
    if (!Object.prototype.hasOwnProperty.call(KINDS, s.kind)) return null;
    const text = String(s.text || '').replace(/\s+/g, ' ').trim().slice(0, 60);
    let emoji = [...String(s.emoji || '').trim()].slice(0, 4).join('');
    while (emoji.length > 8) emoji = [...emoji].slice(0, -1).join('');
    const until = Math.max(0, Math.round(Number(s.until) || 0));
    if (until && until <= now) return null;
    if (s.kind === 'custom' && !text && !emoji) return null;
    return { kind: s.kind, text, emoji, until, at: now };
  }

  /** Авто-статус по записи присутствия в проекте: 'call', 'away', 'work' или null */
  function autoOf(p, now) {
    if (!p) return null;
    if (now - Number(p.callAt || 0) < CALL_FRESH_MS) return 'call';
    if (p.where !== 'board' && p.where !== undefined) return null;
    if (now - Number(p.lastActive || 0) >= ONLINE_MS) return null;
    const input = Number(p.inputAt || 0);
    if (input && now - input >= IDLE_MS) return 'away';
    return 'work';
  }

  /** Подпись над человеком: свой статус важнее авто; «В работе» подписи не даёт */
  function badge(st, auto, now) {
    const v = view(st, now);
    if (v) return [v.emoji, v.text, untilText(v.until, now)].filter(Boolean).join(' ');
    const a = auto && auto !== 'work' ? AUTO[auto] : null;
    return a ? `${a.emoji} ${a.text}` : '';
  }

  const api = { KINDS, AUTO, IDLE_MS, active, isDnd, view, untilText, untilFor, clean, autoOf, badge };
  if (typeof document === 'undefined') return api;

  // =================== дальше — только в браузере ===================
  let G = null;
  const cache = new Map(); // uid → запись статуса (или null)
  const subs = new Map(); // uid → отписка
  const listeners = new Set();
  let myId = null;
  let wasDnd = null; // null — своя запись ещё не пришла
  let lastInput = Date.now();

  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const fs = () => (G && G.firebase && G.firebase.firestore ? G.firebase.firestore() : null);
  const emit = (uid) => listeners.forEach((fn) => { try { fn(uid); } catch (e) { /* ignore */ } });

  /** Следить за статусом человека; ответ — из кэша сразу, потом обновления через onChange */
  function watch(uid) {
    if (!uid || subs.has(uid) || !fs()) return cache.get(uid) || null;
    subs.set(uid, () => {});
    try {
      const un = fs().collection('statuses').doc(uid).onSnapshot((snap) => {
        cache.set(uid, snap.exists ? snap.data() : null);
        emit(uid);
        if (uid === myId) mineChanged();
      }, () => { cache.set(uid, null); });
      subs.set(uid, un);
    } catch (e) { /* правила ещё старые */ }
    return cache.get(uid) || null;
  }
  const get = (uid) => { watch(uid); return cache.get(uid) || null; };
  const onChange = (fn) => { listeners.add(fn); return () => listeners.delete(fn); };
  const mine = () => (myId ? cache.get(myId) || null : null);
  const quiet = () => isDnd(mine(), Date.now());

  async function set(input) {
    if (!myId || !fs()) throw new Error('Войдите в Blocko.');
    const doc = clean(input, Date.now());
    if (!doc) throw new Error('Напишите статус или выберите смайлик.');
    await fs().collection('statuses').doc(myId).set(doc);
    cache.set(myId, doc); emit(myId); mineChanged();
  }
  async function clear() {
    if (!myId || !fs()) return;
    await fs().collection('statuses').doc(myId).delete();
    cache.set(myId, null); emit(myId); mineChanged();
  }

  // ---------- после «Не беспокоить» — кто звонил ----------
  const SEEN_KEY = 'blocko_dnd_missed_seen';
  function mineChanged() {
    const now = Date.now();
    const dnd = isDnd(mine(), now);
    // сняли «Не беспокоить» (или он закончился, пока страница была закрыта) — кто звонил
    if (!dnd && wasDnd !== false && myId && cache.has(myId)) showMissed();
    if (wasDnd === null && !(myId && cache.has(myId))) { paintEntries(); return; }
    wasDnd = dnd;
    paintEntries();
  }
  async function showMissed() {
    if (!myId || !fs()) return;
    let seen = 0;
    try { seen = Number(G.localStorage.getItem(SEEN_KEY) || 0); } catch (e) { /* ignore */ }
    try {
      const snap = await fs().collection('calls').where('to', '==', myId).where('status', '==', 'missed').where('dnd', '==', true).limit(50).get();
      const list = snap.docs.map((d) => d.data()).filter((c) => Number(c.at || 0) > seen).sort((a, b) => Number(a.at) - Number(b.at));
      try { G.localStorage.setItem(SEEN_KEY, String(Date.now())); } catch (e) { /* ignore */ }
      if (!list.length) return;
      const names = [...new Set(list.map((c) => (c.users && c.users[c.from] && c.users[c.from].name) || 'Коллега'))];
      toast(`Пока у вас было «Не беспокоить», звонили: ${names.slice(0, 4).join(', ')}${names.length > 4 ? ` и ещё ${names.length - 4}` : ''}.`);
    } catch (e) { /* нет доступа — молчим */ }
  }

  function toast(text) {
    let el = G.document.getElementById('bsToast');
    if (!el) {
      el = G.document.createElement('div');
      el.id = 'bsToast';
      el.setAttribute('role', 'status');
      el.className = 'fixed z-[2120] left-1/2 -translate-x-1/2 bottom-24 max-w-[92vw] rounded-xl bg-gray-900 text-white text-sm px-4 py-2.5 shadow-xl';
      G.document.body.appendChild(el);
    }
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => el.classList.add('hidden'), 7000);
  }

  // ---------- окно выбора статуса ----------
  const CHIPS = [['dnd', '⛔', 'Не беспокоить'], ['lunch', '🍽️', 'Обед'], ['break', '☕', 'Перерыв']];
  const EMOJI = ['💬', '🚗', '🏠', '🤒', '🎧', '📚', '✈️', '🎯', '🧠', '📞'];
  const DURATIONS = [['30m', '30 минут'], ['1h', '1 час'], ['2h', '2 часа'], ['eod', 'До конца дня'], ['none', 'Пока не сниму'], ['at', 'До времени…']];

  function openPicker() {
    if (!myId) { toast('Войдите в Blocko, чтобы поставить статус.'); return; }
    const d = G.document;
    const old = d.getElementById('bsModal');
    if (old) old.remove();
    const cur = view(mine(), Date.now());
    const st = { kind: cur ? cur.kind : 'dnd', emoji: cur && cur.kind === 'custom' ? cur.emoji : '💬', text: cur && cur.kind === 'custom' ? cur.text : '', dur: cur ? (cur.until ? 'at' : 'none') : '1h', at: cur && cur.until ? hm(new Date(cur.until)) : '' };
    const wrap = d.createElement('div');
    wrap.id = 'bsModal';
    wrap.className = 'fixed inset-0 z-[2200] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-sm p-0 sm:p-4';
    wrap.innerHTML = `
      <div role="dialog" aria-modal="true" aria-labelledby="bsTitle" class="w-full sm:max-w-md bg-white dark:bg-gray-900 text-gray-900 dark:text-white rounded-t-3xl sm:rounded-3xl shadow-2xl p-5 max-h-[90vh] overflow-y-auto">
        <div class="flex items-center justify-between mb-3">
          <h2 id="bsTitle" class="text-lg font-bold">Ваш статус</h2>
          <button type="button" data-bs="close" class="w-9 h-9 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 text-xl leading-none" aria-label="Закрыть">×</button>
        </div>
        ${cur ? `<p class="mb-3 text-sm text-gray-500 dark:text-gray-400">Сейчас: ${esc(badge(mine(), null, Date.now()))}</p>` : ''}
        <div class="grid grid-cols-3 gap-2" role="radiogroup" aria-label="Статус">
          ${CHIPS.map(([k, e, t]) => `<button type="button" role="radio" data-kind="${k}" class="bs-chip rounded-2xl border px-2 py-3 text-sm font-medium flex flex-col items-center gap-1"><span class="text-xl" aria-hidden="true">${e}</span>${t}</button>`).join('')}
        </div>
        <button type="button" role="radio" data-kind="custom" class="bs-chip mt-2 w-full rounded-2xl border px-3 py-2.5 text-sm font-medium text-left">✏️ Свой статус</button>
        <div id="bsCustom" class="hidden mt-3">
          <div class="flex flex-wrap gap-1.5 mb-2" aria-label="Смайлик">${EMOJI.map((e) => `<button type="button" data-emoji="${e}" class="bs-emo w-9 h-9 rounded-xl border text-lg" aria-label="Смайлик ${e}">${e}</button>`).join('')}</div>
          <input id="bsText" type="text" maxlength="60" placeholder="Например: у клиента до обеда" class="w-full px-3.5 py-2.5 rounded-xl bg-gray-50 dark:bg-white/[0.04] border border-gray-200 dark:border-white/[0.08] text-sm outline-none focus:ring-2 focus:ring-blue-500/40" />
        </div>
        <p class="mt-4 mb-2 text-xs font-semibold text-gray-500 dark:text-gray-400">Сколько держать</p>
        <div class="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Сколько держать">
          ${DURATIONS.map(([k, t]) => `<button type="button" role="radio" data-dur="${k}" class="bs-dur rounded-full border px-3 py-1.5 text-sm">${t}</button>`).join('')}
        </div>
        <input id="bsAt" type="time" class="hidden mt-2 px-3 py-2 rounded-xl bg-gray-50 dark:bg-white/[0.04] border border-gray-200 dark:border-white/[0.08] text-sm" aria-label="До какого времени" />
        <p id="bsHint" class="mt-3 text-xs text-gray-500 dark:text-gray-400"></p>
        <p id="bsErr" class="hidden mt-2 text-sm text-red-600" role="alert"></p>
        <div class="mt-4 flex gap-2">
          ${cur ? '<button type="button" data-bs="clear" class="flex-1 h-11 rounded-2xl bg-gray-100 dark:bg-gray-800 font-semibold text-sm">Снять статус</button>' : ''}
          <button type="button" data-bs="save" class="flex-1 h-11 rounded-2xl bg-blue-600 hover:bg-blue-500 text-white font-semibold text-sm">Сохранить</button>
        </div>
      </div>`;
    d.body.appendChild(wrap);
    const q = (s) => wrap.querySelector(s);
    q('#bsText').value = st.text;
    q('#bsAt').value = st.at;
    const paint = () => {
      wrap.querySelectorAll('.bs-chip').forEach((b) => {
        const on = b.dataset.kind === st.kind;
        b.setAttribute('aria-checked', String(on));
        b.classList.toggle('border-blue-600', on); b.classList.toggle('bg-blue-50', on); b.classList.toggle('dark:bg-blue-500/10', on);
        b.classList.toggle('border-gray-200', !on); b.classList.toggle('dark:border-gray-700', !on);
      });
      wrap.querySelectorAll('.bs-emo').forEach((b) => { const on = b.dataset.emoji === st.emoji; b.classList.toggle('border-blue-600', on); b.classList.toggle('border-gray-200', !on); b.classList.toggle('dark:border-gray-700', !on); });
      wrap.querySelectorAll('.bs-dur').forEach((b) => {
        const on = b.dataset.dur === st.dur;
        b.setAttribute('aria-checked', String(on));
        b.classList.toggle('border-blue-600', on); b.classList.toggle('bg-blue-600', on); b.classList.toggle('text-white', on);
        b.classList.toggle('border-gray-200', !on); b.classList.toggle('dark:border-gray-700', !on);
      });
      q('#bsCustom').classList.toggle('hidden', st.kind !== 'custom');
      q('#bsAt').classList.toggle('hidden', st.dur !== 'at');
      q('#bsHint').textContent = st.kind === 'dnd'
        ? 'Звонки вам не звонят и приходят как пропущенные, сообщения приходят без звука. Коллеги видят этот статус.'
        : 'Коллеги видят статус над вашим героем в офисе, в чате и в личных сообщениях.';
    };
    const close = () => { wrap.remove(); d.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    d.addEventListener('keydown', onKey);
    wrap.addEventListener('click', async (e) => {
      if (e.target === wrap) { close(); return; }
      const b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.kind) { st.kind = b.dataset.kind; if (st.kind === 'custom') setTimeout(() => q('#bsText').focus(), 0); }
      if (b.dataset.emoji) st.emoji = b.dataset.emoji;
      if (b.dataset.dur) { st.dur = b.dataset.dur; if (st.dur === 'at') setTimeout(() => q('#bsAt').focus(), 0); }
      if (b.dataset.bs === 'close') { close(); return; }
      if (b.dataset.bs === 'clear') { try { await clear(); close(); toast('Статус снят.'); } catch (err) { showErr('Не получилось снять статус. Попробуйте ещё раз.'); } return; }
      if (b.dataset.bs === 'save') {
        const now = Date.now();
        const choice = st.dur === 'at' ? q('#bsAt').value : st.dur;
        const until = untilFor(choice, now);
        if (st.dur === 'at' && !until) { showErr('Укажите время, до которого держать статус.'); return; }
        try {
          await set({ kind: st.kind, text: st.kind === 'custom' ? q('#bsText').value : '', emoji: st.kind === 'custom' ? st.emoji : '', until });
          close();
          toast(`Статус: ${badge(mine(), null, Date.now())}`);
        } catch (err) { showErr(err && err.message && !/permission/i.test(err.message) ? err.message : 'Не получилось сохранить статус. Попробуйте ещё раз.'); }
        return;
      }
      paint();
    });
    const showErr = (t) => { const el = q('#bsErr'); el.textContent = t; el.classList.remove('hidden'); };
    paint();
    const first = q(`.bs-chip[data-kind="${st.kind}"]`);
    if (first) first.focus();
  }

  // ---------- кнопки «статус» на страницах: любой элемент с data-status-entry ----------
  function paintEntries() {
    if (!G) return;
    const v = view(mine(), Date.now());
    G.document.querySelectorAll('[data-status-entry]').forEach((el) => {
      const label = el.querySelector('[data-status-label]');
      const ic = el.querySelector('[data-status-emoji]');
      if (label) label.textContent = v ? [v.text, untilText(v.until, Date.now())].filter(Boolean).join(' ') : 'Поставить статус';
      if (ic) ic.textContent = v ? (v.emoji || '💬') : '🙂';
      el.title = v ? `Статус: ${badge(mine(), null, Date.now())}` : 'Поставить статус';
      el.setAttribute('aria-label', el.title);
    });
  }

  function boot(g) {
    G = g;
    // последнее касание мыши и клавиатуры — для «Отошёл»
    const touch = () => { lastInput = Date.now(); };
    ['pointerdown', 'keydown', 'wheel', 'touchstart'].forEach((ev) => g.addEventListener(ev, touch, { passive: true, capture: true }));
    let mv = 0;
    g.addEventListener('pointermove', () => { const n = Date.now(); if (n - mv > 5000) { mv = n; touch(); } }, { passive: true, capture: true });
    g.document.addEventListener('click', (e) => {
      const el = e.target.closest && e.target.closest('[data-status-entry]');
      if (el) { e.preventDefault(); openPicker(); }
    });
    // срок статуса истёк — перерисовать (раз в минуту)
    setInterval(() => { emit(null); mineChanged(); }, 60 * 1000);
    const start = () => {
      if (!g.firebase || !g.firebase.auth) return;
      g.firebase.auth().onAuthStateChanged((u) => {
        myId = u ? u.uid : null;
        wasDnd = null;
        if (myId) { watch(myId); }
        paintEntries();
      });
    };
    if (g.document.readyState === 'loading') g.document.addEventListener('DOMContentLoaded', start); else start();
  }

  return Object.assign(api, { boot, watch, get, onChange, mine, quiet, set, clear, openPicker, paint: paintEntries, toast, lastInput: () => lastInput, myId: () => myId });
});
