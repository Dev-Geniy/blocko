// Blocko Office: шапка со шторками. Списки «Чат», «Онлайн», «Задачи команды на сегодня», «Мои задачи»,
// «Встречи сегодня» раскрываются шторками вниз (можно несколько рядом, ширину тянут мышью), справа окна
// «Заметки», «Закладки», «Календарь», «Слайды». Пробел прячет всё и курсор, пробел ещё раз возвращает.
// Расчёты — в city-drawers.js (BlockoCityDrawers), здесь только экран и данные.
//
// Чат — тот же, что в проекте Blocko: boards/{id}/chat, то же сообщение и та же отметка «прочитано».
// Встречи — из личного Планера (schedules_v2/primary_{uid}). Заметки и закладки — users/{uid}/office/desk.
let Dr = null;
const $ = (id) => document.getElementById(id);
const lsGet = (k) => { try { return localStorage.getItem(k); } catch (e) { return null; } };
const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* приватный режим */ } };
const mobile = () => matchMedia('(max-width: 639px)').matches;
const timeOf = (ts) => (ts ? new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '');
const tsOf = (t) => (!t ? 0 : typeof t.toMillis === 'function' ? t.toMillis() : typeof t === 'number' ? t : t.seconds ? t.seconds * 1000 : 0);

/**
 * ctx: S, DEMO, esc, icons, toast, db(), openBoard(), peopleHtml(), bindPeople(el), workingNow(), lookBy(dx, dy), canvas, onZen(on)
 */
export function initDrawers(ctx) {
  Dr = window.BlockoCityDrawers;
  if (!Dr || !document.getElementById('cityLists')) return null; // без шапки офис всё равно работает
  const { S, DEMO, esc } = ctx;
  const icon = (name, cls = 'w-4 h-4') => `<i data-lucide="${name}" class="${cls}"></i>`;
  const layoutKey = () => `blocko_office_drawers_${S.uid || 'demo'}`;
  let st = Dr.normState((() => { try { return JSON.parse(lsGet(layoutKey()) || 'null'); } catch (e) { return null; } })());
  let zen = false;
  const data = { msgs: [], chatFor: null, chatUnsub: null, meetings: [], meetAt: 0, desk: null, deskLoaded: false };
  const save = () => lsSet(layoutKey(), JSON.stringify(st));

  // ---------- кнопки в шапке ----------
  $('cityLists').innerHTML = Dr.LISTS.map((l) => `<button type="button" class="city-tab-btn" data-list="${l.id}" aria-pressed="false" title="${esc(l.name)} (${l.key})" aria-label="${esc(l.name)}">${icon(l.icon)}<span class="city-tab-label">${esc(l.short)}</span><span class="city-count hidden" data-count="${l.id}"></span></button>`).join('');
  $('cityTools').innerHTML = Dr.TOOLS.map((t) => `<button type="button" class="city-tool-btn" data-tool="${t.id}" title="${esc(t.name)} (${t.key})" aria-label="${esc(t.name)}">${icon(t.icon)}</button>`).join('');
  $('cityLists').addEventListener('click', (e) => { const b = e.target.closest('[data-list]'); if (b) toggleList(b.dataset.list); });
  $('cityTools').addEventListener('click', (e) => { const b = e.target.closest('[data-tool]'); if (b) openWin(b.dataset.tool); });

  function toggleList(id) {
    if (zen) setZen(false);
    st = Dr.toggle(st, id, { single: mobile() });
    save();
    render();
  }

  // ---------- шторки ----------
  const box = $('cityDrawers');
  const els = new Map(); // id → section
  function drawerEl(id) {
    if (els.has(id)) return els.get(id);
    const l = Dr.LISTS.find((x) => x.id === id);
    const el = document.createElement('section');
    el.className = 'city-drawer';
    el.dataset.drawer = id;
    el.innerHTML = `<div class="city-drawer-head">${icon(l.icon, 'w-4 h-4 text-blue-600 dark:text-blue-400')}<span class="flex-1 truncate">${esc(l.name)}</span>
        <button type="button" data-pin aria-pressed="false" title="Закрепить: оставить маленькой, когда всё спрятано пробелом" aria-label="Закрепить">${icon('pin', 'w-3.5 h-3.5')}</button>
        <button type="button" data-close title="Свернуть (${l.key})" aria-label="Свернуть">${icon('chevron-up', 'w-4 h-4')}</button></div>
      <div class="city-drawer-body" data-body></div>
      ${id === 'chat' ? `<div class="city-drawer-foot"><form class="city-chat-form" data-chat-form><textarea rows="1" maxlength="5000" placeholder="Сообщение в чат проекта" aria-label="Сообщение в чат проекта"></textarea>
        <button type="submit" class="w-9 h-9 shrink-0 rounded-xl bg-blue-600 text-white flex items-center justify-center" aria-label="Отправить">${icon('send', 'w-4 h-4')}</button></form></div>` : ''}
      <div class="city-drawer-grip" data-grip title="Потяните, чтобы изменить ширину"></div>`;
    el.querySelector('[data-close]').addEventListener('click', () => toggleList(id));
    el.querySelector('[data-pin]').addEventListener('click', () => { st = Dr.togglePin(st, id); save(); render(); });
    grip(el, id);
    if (id === 'chat') chatForm(el);
    els.set(id, el);
    fill(id, el);
    return el;
  }

  function grip(el, id) {
    const g = el.querySelector('[data-grip]');
    g.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      g.setPointerCapture(e.pointerId);
      g.classList.add('is-drag');
      const x0 = e.clientX, w0 = el.getBoundingClientRect().width;
      const move = (ev) => { st = Dr.setWidth(st, id, w0 + ev.clientX - x0); el.style.width = `${Dr.widthOf(st, id)}px`; };
      const up = () => { g.classList.remove('is-drag'); g.removeEventListener('pointermove', move); save(); };
      g.addEventListener('pointermove', move);
      g.addEventListener('pointerup', up, { once: true });
      g.addEventListener('pointercancel', up, { once: true });
    });
  }

  function render() {
    const vis = Dr.visible(st, zen);
    const want = new Set(vis.map((v) => v.id));
    for (const [id, el] of els) if (!want.has(id)) { el.remove(); if (!st.open.includes(id)) els.delete(id); }
    for (const v of vis) {
      const el = drawerEl(v.id);
      el.classList.toggle('is-compact', v.compact);
      el.style.width = `${Dr.widthOf(st, v.id)}px`;
      el.querySelector('[data-pin]').setAttribute('aria-pressed', String(st.pinned.includes(v.id)));
      box.appendChild(el); // порядок — как открывали
    }
    document.querySelectorAll('#cityLists [data-list]').forEach((b) => b.setAttribute('aria-pressed', String(st.open.includes(b.dataset.list))));
    if (st.open.includes('chat') && !zen) markRead();
    if (st.open.includes('meetings')) loadMeetings();
    ctx.icons();
  }

  // ---------- что внутри шторок ----------
  const today = () => Dr.dayKey(new Date());
  const lists = {};
  function compute() {
    const board = S.board || {};
    lists.team = Dr.teamToday(board, S.cards, today());
    const me = (board.users || {})[S.uid] || {};
    lists.mine = Dr.mineOf(board, S.cards, S.uid, me.name || S.name, today());
    const now = new Date();
    lists.meetings = Dr.meetingsToday(data.meetings, today(), now.getHours() * 60 + now.getMinutes());
  }
  const taskRow = (c, extra = '') => `<button type="button" class="city-task" data-open-board>
      <span class="mt-1 w-1.5 h-1.5 rounded-full shrink-0 ${c.when === 'overdue' ? 'bg-red-500' : 'bg-blue-500'}"></span>
      <span class="min-w-0 flex-1"><span class="block font-medium leading-snug">${esc(c.title)}</span>
      <span class="block text-xs text-gray-500 truncate">${esc([c.col, c.people && c.people.length ? c.people.join(', ') : '', extra].filter(Boolean).join(' · '))}</span></span></button>`;
  const whenText = { overdue: 'просрочено', today: 'сегодня', later: '', '': '' };
  const dueText = (c) => (c.when === 'later' ? `до ${String(c.due).slice(8, 10)}.${String(c.due).slice(5, 7)}` : whenText[c.when] || '');

  function fill(id, el = els.get(id)) {
    if (!el) return;
    const body = el.querySelector('[data-body]');
    if (id === 'chat') { fillChat(body); return; }
    if (id === 'online') { body.innerHTML = ctx.peopleHtml(); ctx.bindPeople(body); ctx.icons(); return; }
    compute();
    let html = '';
    if (id === 'team') {
      const t = lists.team;
      const now = ctx.workingNow();
      html += `<div class="city-sub">Срок сегодня</div>${t.due.length ? t.due.map((c) => taskRow(c)).join('') : '<div class="city-empty">На сегодня сроков нет.</div>'}`;
      html += `<div class="city-sub">В работе</div>${t.doing.length ? t.doing.map((c) => taskRow(c)).join('') : '<div class="city-empty">В колонке «В работе» пусто.</div>'}`;
      if (now.length) html += `<div class="city-sub">Сейчас открыли</div>${now.map((w) => `<div class="city-row"><span class="city-dot" style="background:#22c55e"></span><span class="min-w-0 flex-1"><span class="block font-medium truncate">${esc(w.card)}</span><span class="block text-xs text-gray-500">${esc(w.name)}</span></span></div>`).join('')}`;
    } else if (id === 'mine') {
      const m = lists.mine;
      html = m.length ? m.slice(0, 40).map((c) => taskRow(c, dueText(c))).join('') : '<div class="city-empty">Задач с вашим именем нет. Отметьте себя на карточке задачи в проекте.</div>';
    } else if (id === 'meetings') {
      const m = lists.meetings;
      if (ctx.teamMeetsHtml) html += ctx.teamMeetsHtml() + '<div class="city-sub">Мой Планер</div>';
      html += m.length ? m.map((x) => `<div class="city-row ${x.state === 'past' ? 'opacity-50' : ''}"><span class="w-12 shrink-0 text-xs font-semibold ${x.state === 'now' ? 'text-emerald-600' : 'text-gray-500'}">${esc(x.start)}</span>
          <span class="min-w-0 flex-1"><span class="block font-medium truncate">${esc(x.title)}</span><span class="block text-xs text-gray-500">${x.state === 'now' ? 'идёт сейчас' : x.state === 'past' ? 'прошла' : `до ${esc(x.end || '')}`}</span></span></div>`).join('')
        : '<div class="city-empty">Сегодня встреч в Планере нет.</div>';
      html += `<button type="button" class="city-act mt-2" data-planner>Открыть Планер ${icon('external-link', 'w-3.5 h-3.5')}</button>`;
    }
    body.innerHTML = html;
    body.querySelectorAll('[data-open-board]').forEach((b) => b.addEventListener('click', ctx.openBoard));
    if (id === 'meetings' && ctx.bindMeets) ctx.bindMeets(body);
    const pl = body.querySelector('[data-planner]');
    if (pl) pl.addEventListener('click', () => openWin('planner'));
    ctx.icons();
  }

  function counters() {
    compute();
    const now = Date.now();
    const lastRead = Number(lsGet(`blocko_chat_read_${S.boardId}`)) || 0;
    const n = {
      chat: Dr.unread(data.msgs, lastRead, S.uid),
      online: ctx.onlineCount(now),
      team: lists.team.count,
      mine: Dr.mineCount(lists.mine),
      meetings: Dr.meetingsCount(lists.meetings) + (ctx.teamMeetsCount ? ctx.teamMeetsCount() : 0),
    };
    for (const [id, v] of Object.entries(n)) {
      const el = document.querySelector(`[data-count="${id}"]`);
      if (!el) continue;
      el.textContent = v > 99 ? '99+' : String(v);
      el.classList.toggle('hidden', !v);
      el.classList.toggle('is-hot', id === 'chat' && v > 0);
    }
  }

  function refresh(what) {
    counters();
    for (const id of st.open) if (id !== 'chat' && (!what || what === id || (what === 'cards' && (id === 'team' || id === 'mine')) || (what === 'people' && (id === 'online' || id === 'team')))) fill(id);
  }

  // ---------- чат проекта ----------
  function chatSub() {
    if (data.chatFor === S.boardId) return;
    if (data.chatUnsub) { data.chatUnsub(); data.chatUnsub = null; }
    data.chatFor = S.boardId;
    data.msgs = [];
    if (DEMO) {
      const t = Date.now();
      data.msgs = [
        { id: 'd1', uid: 'demo0', name: (window.blockoDemoName ? window.blockoDemoName('Аня') : 'Аня'), text: 'Доброе утро! Лендинг сегодня докрашу.', ts: t - 40 * 60000 },
        { id: 'd2', uid: 'demo3', name: (window.blockoDemoName ? window.blockoDemoName('Олег') : 'Олег'), text: 'Клиент прислал правки к прайсу, кину в задачу.', ts: t - 12 * 60000 },
      ];
      refreshChat();
      return;
    }
    const db = ctx.db();
    if (!db || !S.boardId) return;
    try {
      data.chatUnsub = db.collection('boards').doc(S.boardId).collection('chat').orderBy('timestamp').limitToLast(30).onSnapshot((snap) => {
        data.msgs = snap.docs.map((d) => {
          const m = d.data() || {};
          const u = m.user || {};
          return { id: d.id, uid: u.id, name: u.name || 'Участник', text: m.text || '', sticker: m.sticker, att: m.attachment && m.attachment.type, ts: tsOf(m.timestamp) || m.clientTs || 0 };
        });
        refreshChat();
      }, () => { data.msgs = []; refreshChat(); });
    } catch (e) { /* без базы */ }
  }
  function refreshChat() {
    counters();
    const el = els.get('chat');
    if (el) fillChat(el.querySelector('[data-body]'));
    if (st.open.includes('chat') && !zen) markRead();
  }
  const ATT = { image: '🖼 Фото', file: '📎 Файл', voice: '🎤 Голосовое' };
  function fillChat(body) {
    const atBottom = body.scrollHeight - body.scrollTop - body.clientHeight < 40;
    body.innerHTML = data.msgs.length ? data.msgs.map((m) => `<div class="city-msg"><div class="flex items-baseline gap-2"><span class="font-semibold text-xs ${m.uid === S.uid ? 'text-blue-600 dark:text-blue-400' : ''}">${esc(m.uid === S.uid ? 'Вы' : m.name)}</span><span class="text-[11px] text-gray-400">${timeOf(m.ts)}</span></div>
        <div class="city-msg-text"${m.text ? ' translate="no"' : ''}>${m.text ? esc(m.text) : m.sticker ? 'Стикер' : esc(ATT[m.att] || 'Сообщение')}</div></div>`).join('')
      : '<div class="city-empty">Сообщений пока нет. Напишите команде первым.</div>';
    if (atBottom || !body.dataset.seen) { body.scrollTop = body.scrollHeight; body.dataset.seen = '1'; }
  }
  function markRead() {
    const last = data.msgs.reduce((mx, m) => Math.max(mx, m.ts || 0), 0);
    const key = `blocko_chat_read_${S.boardId}`;
    if (last && last > (Number(lsGet(key)) || 0)) { lsSet(key, String(last)); counters(); }
  }
  function chatForm(el) {
    const form = el.querySelector('[data-chat-form]');
    const ta = form.querySelector('textarea');
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); form.requestSubmit(); } });
    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const text = ta.value.replace(/\s+$/g, '');
      if (!text.trim()) return;
      if (DEMO) { data.msgs.push({ id: `l${Date.now()}`, uid: S.uid, name: 'Вы', text, ts: Date.now() }); ta.value = ''; refreshChat(); return; }
      const db = ctx.db();
      if (!db || !S.boardId) return;
      const users = (S.board && S.board.users) || {};
      const u = users[S.uid] || {};
      const col = db.collection('boards').doc(S.boardId).collection('chat');
      const payload = {
        text,
        user: { id: S.uid, name: u.name || S.name || 'Участник', avatar: u.avatar || null, customAvatar: u.customAvatar || null, badgeStatus: u.badgeStatus || null, badgeConfig: u.badgeConfig || null },
        likes: [], clientTs: Date.now(), mentions: Dr.mentionsIn(text, users, S.uid),
        timestamp: firebase.firestore.FieldValue.serverTimestamp(),
      };
      ta.value = '';
      col.doc().set(payload).catch((err) => {
        ta.value = text;
        ctx.toast(err && err.code === 'permission-denied' ? 'Нет прав писать в чат этого проекта.' : 'Сообщение не ушло. Проверьте интернет и отправьте ещё раз.');
      });
    });
  }

  // ---------- встречи из Планера ----------
  async function loadMeetings(force) {
    if (!force && Date.now() - data.meetAt < 5 * 60000) return;
    data.meetAt = Date.now();
    if (DEMO) {
      const d = today();
      data.meetings = [{ id: 'm1', title: 'Планёрка', date: d, timeStart: '09:30', timeEnd: '09:45' }, { id: 'm2', title: 'Созвон с клиентом', date: d, timeStart: '15:00', timeEnd: '15:30' }];
    } else {
      const db = ctx.db();
      if (!db || !S.uid) return;
      try {
        const snap = await db.collection('schedules_v2').doc(`primary_${S.uid}`).get();
        data.meetings = (snap.exists && Array.isArray(snap.data().items)) ? snap.data().items : [];
      } catch (e) { data.meetings = []; }
    }
    refresh('meetings');
  }

  // ---------- окна: заметки, закладки, календарь, слайды ----------
  const WIN = {
    notes: { name: 'Заметки', icon: 'sticky-note', key: 'N' },
    bookmarks: { name: 'Закладки', icon: 'bookmark', key: 'B' },
    calendar: { name: 'Календарь', icon: 'calendar-days', key: 'K' },
    slides: { name: 'Слайды последней презентации', icon: 'presentation', key: 'P' },
    planner: { name: 'Планер', icon: 'calendar-clock', key: '' },
  };
  let winOpen = '';
  function openWin(id) {
    const w = WIN[id];
    if (!w) return;
    if (winOpen === id) { closeWin(); return; }
    if (zen) setZen(false);
    winOpen = id;
    if (id === 'notes') noteOpen = -1;
    $('cityWinTitle').innerHTML = `${icon(w.icon, 'w-4 h-4 text-blue-600 dark:text-blue-400')}<span>${esc(w.name)}</span>${w.key ? `<span class="city-help-key ml-1 hidden sm:inline-flex">${w.key}</span>` : ''}`;
    const body = $('cityWinBody');
    body.className = 'flex-1 min-h-0 overflow-auto';
    if (id === 'calendar' || id === 'planner') {
      body.classList.remove('overflow-auto');
      body.innerHTML = DEMO ? '<div class="p-6 text-sm text-gray-500">В демо календаря нет. В вашем офисе здесь откроется ваш календарь Blocko со всеми сроками задач.</div>'
        : `<iframe title="${esc(w.name)}" class="w-full h-full bg-white" src="${id === 'calendar' ? 'calendar.html' : 'schedule.html'}"></iframe>`;
    } else if (id === 'slides') {
      body.innerHTML = `<div class="h-full flex flex-col items-center justify-center text-center p-8 gap-3">
        <span class="w-14 h-14 rounded-2xl bg-blue-50 dark:bg-blue-500/10 text-blue-600 flex items-center justify-center">${icon('presentation', 'w-7 h-7')}</span>
        <div class="font-semibold">Презентаций пока не было</div>
        <p class="text-sm text-gray-500 max-w-sm">Когда в переговорной покажут слайды, здесь останутся слайды последней презентации, чтобы их можно было пролистать ещё раз.</p></div>`;
    } else {
      body.innerHTML = '<div class="p-6 text-sm text-gray-500">Загружаю…</div>';
      loadDesk().then(() => { if (winOpen === id) (id === 'notes' ? drawNotes : drawLinks)(body); });
    }
    $('cityWin').classList.remove('hidden');
    $('cityWin').classList.add('flex');
    ctx.icons();
  }
  function closeWin() {
    if (!winOpen) return false;
    flushNotes();
    winOpen = '';
    $('cityWin').classList.add('hidden');
    $('cityWin').classList.remove('flex');
    $('cityWinBody').innerHTML = '';
    return true;
  }
  $('cityWinClose').addEventListener('click', closeWin);
  $('cityWin').addEventListener('click', (e) => { if (e.target === $('cityWin')) closeWin(); });

  // Заметки и закладки: в этом браузере сразу, в аккаунте — чтобы были на любом устройстве
  const deskKey = () => `blocko_office_desk_${S.uid || 'demo'}`;
  const deskRef = () => (DEMO || !ctx.db() || !S.uid ? null : ctx.db().collection('users').doc(S.uid).collection('office').doc('desk'));
  const normDesk = (d) => ({ notes: String((d && d.notes) || '').slice(0, 20000), links: Dr.normLinks(d && d.links), updatedAt: Number(d && d.updatedAt) || 0 });
  async function loadDesk() {
    if (data.deskLoaded) return;
    let local = null;
    try { local = normDesk(JSON.parse(lsGet(deskKey()) || 'null')); } catch (e) { local = normDesk(null); }
    data.desk = local;
    const ref = deskRef();
    if (ref) {
      try { const snap = await ref.get(); if (snap.exists) { const cloud = normDesk(snap.data()); if (cloud.updatedAt >= local.updatedAt) data.desk = cloud; } } catch (e) { /* только этот браузер */ }
    }
    data.deskLoaded = true;
  }
  let deskTimer = null, deskWarned = false;
  function saveDesk(now) {
    data.desk.updatedAt = Date.now();
    lsSet(deskKey(), JSON.stringify(data.desk));
    clearTimeout(deskTimer);
    const push = () => {
      const ref = deskRef();
      if (!ref) return;
      ref.set({ notes: data.desk.notes, links: data.desk.links, updatedAt: data.desk.updatedAt }).catch(() => {
        if (!deskWarned) { deskWarned = true; ctx.toast('Сохранил в этом браузере. В аккаунт сохраню, когда появится связь.'); }
      });
    };
    if (now) push(); else deskTimer = setTimeout(push, 1200);
    if (ctx.onNotes) ctx.onNotes(data.desk.notes);
  }
  let notesDirty = false;
  function flushNotes() { if (notesDirty) { notesDirty = false; saveDesk(true); } }
  // Заметки — листочки, как в приложении для заметок: заголовок и начало текста; последний — «+» для новой.
  // Листочек открывается целиком: заголовок, текст, «+ » в начале строки — пункт списка с точкой.
  let noteOpen = -1, noteList = null;
  const NOTE_HUES = ['amber', 'sky', 'rose', 'lime', 'violet', 'orange'];
  function drawNotes(body) {
    noteList = Dr.parseNotes(data.desk.notes);
    if (noteOpen >= 0) { drawNote(body); return; }
    body.innerHTML = `<div class="p-4 sm:p-5">
      <div class="city-notes-grid">${noteList.map((n, i) => `<button type="button" class="city-note is-${NOTE_HUES[i % NOTE_HUES.length]}" data-note="${i}">
          <b class="city-note-title" translate="no">${esc(Dr.noteTitle(n))}</b>${n.text.trim() ? `<span class="city-note-text" translate="no">${esc(Dr.bulletize(n.text, 0).text.replace(/^ {2}•/gm, "•"))}</span>` : ''}</button>`).join('')}
        <button type="button" class="city-note city-note-add" data-note="new" aria-label="Новая заметка"><span class="city-note-plus">${icon('plus', 'w-6 h-6')}</span><span>Новая заметка</span></button>
      </div>
      <p class="mt-4 text-xs text-gray-500">Видите только вы. Сохраняется само. «+ » в начале строки — пункт списка.</p></div>`;
    body.querySelectorAll('[data-note]').forEach((b) => b.addEventListener('click', () => {
      noteOpen = b.dataset.note === 'new' ? noteList.length : Number(b.dataset.note);
      drawNote(body);
    }));
    ctx.icons();
  }
  function saveNotes() {
    data.desk.notes = Dr.joinNotes(noteList);
    notesDirty = true;
    saveDesk(false);
    if (ctx.onNotes) ctx.onNotes(data.desk.notes);
  }
  function backToNotes(body) {
    // пустой листочек не храним
    noteOpen = -1;
    flushNotes();
    drawNotes(body);
  }
  function drawNote(body) {
    const i = noteOpen;
    if (!noteList[i]) noteList[i] = { title: '', text: '' };
    const n = noteList[i];
    body.innerHTML = `<div class="h-full flex flex-col p-3 sm:p-4 gap-3">
      <div class="flex items-center gap-2">
        <button type="button" id="cityNoteBack" class="h-9 px-3 rounded-xl hover:bg-gray-100 dark:hover:bg-gray-800 text-sm font-semibold flex items-center gap-1.5">${icon('arrow-left', 'w-4 h-4')}<span>Все заметки</span></button>
        <span id="cityNotesState" class="flex-1 text-right text-xs text-gray-500">Видите только вы</span>
        <button type="button" id="cityNoteDel" class="w-9 h-9 rounded-xl hover:bg-red-50 dark:hover:bg-red-500/10 text-gray-400 hover:text-red-500 flex items-center justify-center" title="Удалить заметку" aria-label="Удалить заметку">${icon('trash-2', 'w-4 h-4')}</button>
      </div>
      <div class="city-note-sheet is-${NOTE_HUES[i % NOTE_HUES.length]} flex-1 min-h-0 flex flex-col">
        <input id="cityNoteTitle" maxlength="120" class="city-note-in font-bold text-lg" placeholder="Заголовок" translate="no" />
        <textarea id="cityNoteText" class="city-note-in flex-1 min-h-[12rem] resize-none text-sm leading-relaxed" placeholder="Текст заметки. «+ » в начале строки — пункт списка" translate="no"></textarea>
      </div></div>`;
    const ti = $('cityNoteTitle'), ta = $('cityNoteText');
    ti.value = n.title; ta.value = Dr.bulletize(n.text, 0).text;
    let stTimer = null;
    const changed = () => {
      noteList[i] = { title: ti.value, text: ta.value };
      saveNotes();
      $('cityNotesState').textContent = 'Сохраняю…';
      clearTimeout(stTimer);
      stTimer = setTimeout(() => { if ($('cityNotesState')) $('cityNotesState').textContent = 'Сохранено. Видите только вы'; }, 1300);
    };
    ti.addEventListener('input', changed);
    ta.addEventListener('input', () => {
      const r = Dr.bulletize(ta.value, ta.selectionStart);
      if (r.text !== ta.value) { ta.value = r.text; ta.setSelectionRange(r.caret, r.caret); }
      changed();
    });
    ta.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) {
        const r = Dr.bulletEnter(ta.value, ta.selectionStart);
        if (r) { e.preventDefault(); ta.value = r.text; ta.setSelectionRange(r.caret, r.caret); changed(); }
      }
    });
    ti.addEventListener('keydown', (e) => { if (e.key === 'Enter') { e.preventDefault(); ta.focus(); } });
    for (const el of [ti, ta]) el.addEventListener('keydown', (e) => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); backToNotes(body); } });
    $('cityNoteBack').addEventListener('click', () => backToNotes(body));
    $('cityNoteDel').addEventListener('click', () => {
      if ((n.title || n.text.trim()) && !confirm('Удалить заметку?')) return;
      noteList.splice(i, 1);
      saveNotes();
      backToNotes(body);
    });
    ctx.icons();
    (n.title ? ta : ti).focus();
  }

  // Закладки — ярлыки, как на рабочем столе или в новой вкладке браузера; последний — «+»
  function drawLinks(body, adding) {
    const list = data.desk.links;
    const tile = (l, i) => {
      const f = Dr.linkFace(l);
      return `<div class="city-link">
        <a href="${esc(l.url)}" target="_blank" rel="noopener noreferrer" class="city-link-a" title="${esc(l.url)}">
          <span class="city-link-ico" style="--h:${f.hue}"><span class="city-link-letter">${esc(f.letter)}</span>${f.host ? `<img alt="" loading="lazy" referrerpolicy="no-referrer" src="https://${esc(f.host)}/favicon.ico" />` : ''}</span>
          <span class="city-link-name" translate="no">${esc(l.title)}</span></a>
        <button type="button" data-del="${i}" class="city-link-del" title="Удалить ярлык" aria-label="Удалить ярлык">${icon('x', 'w-3.5 h-3.5')}</button></div>`;
    };
    body.innerHTML = `<div class="p-4 sm:p-5">
      <form id="cityLinkForm" class="${adding ? '' : 'hidden '}mb-4 grid sm:grid-cols-[1fr_1.4fr_auto_auto] gap-2">
        <input id="cityLinkUrl" maxlength="2000" placeholder="Адрес сайта, например figma.com" class="h-10 rounded-xl bg-gray-100 dark:bg-gray-800 px-3 text-sm outline-none focus:ring-4 focus:ring-blue-500/20" />
        <input id="cityLinkTitle" maxlength="120" placeholder="Название (необязательно)" class="h-10 rounded-xl bg-gray-100 dark:bg-gray-800 px-3 text-sm outline-none focus:ring-4 focus:ring-blue-500/20" />
        <button type="submit" class="h-10 px-4 rounded-xl bg-blue-600 text-white text-sm font-semibold">Добавить</button>
        <button type="button" id="cityLinkCancel" class="h-10 px-3 rounded-xl text-sm font-semibold text-gray-500 hover:bg-gray-100 dark:hover:bg-gray-800">Отмена</button></form>
      <div id="cityLinkErr" class="hidden -mt-2 mb-3 text-xs text-red-500"></div>
      <div class="city-links-grid">${list.map(tile).join('')}
        <button type="button" id="cityLinkAdd" class="city-link city-link-add" aria-label="Добавить ярлык"><span class="city-link-ico">${icon('plus', 'w-6 h-6')}</span><span class="city-link-name">Добавить</span></button>
      </div>
      <p class="mt-4 text-xs text-gray-500">${list.length ? 'Видите только вы. Ярлык открывает сайт в новой вкладке.' : 'Сюда складывают сайты для работы: Figma, таблицы, почту. Видите только вы.'}</p></div>`;
    body.querySelectorAll('.city-link-ico img').forEach((img) => {
      img.addEventListener('load', () => { if (img.naturalWidth > 4) img.parentElement.classList.add('has-img'); else img.remove(); });
      img.addEventListener('error', () => img.remove());
    });
    const open = () => { $('cityLinkForm').classList.remove('hidden'); $('cityLinkUrl').focus(); };
    $('cityLinkAdd').addEventListener('click', open);
    $('cityLinkCancel').addEventListener('click', () => drawLinks(body));
    if (adding) $('cityLinkUrl').focus();
    $('cityLinkForm').addEventListener('submit', (e) => {
      e.preventDefault();
      const r = Dr.addLink(data.desk.links, $('cityLinkTitle').value, $('cityLinkUrl').value);
      if (r.error) { $('cityLinkErr').textContent = r.error; $('cityLinkErr').classList.remove('hidden'); return; }
      data.desk.links = r.list;
      saveDesk(true);
      drawLinks(body);
    });
    body.querySelectorAll('[data-del]').forEach((b) => b.addEventListener('click', (e) => {
      e.preventDefault();
      data.desk.links = data.desk.links.filter((_, i) => i !== Number(b.dataset.del));
      saveDesk(true);
      drawLinks(body);
    }));
    ctx.icons();
  }

  // ---------- пробел: спрятать всё и курсор ----------
  function setZen(on) {
    if (zen === on) return;
    zen = on;
    document.body.classList.toggle('city-zen', on);
    if (on) {
      closeWin();
      try { const p = ctx.canvas.requestPointerLock && ctx.canvas.requestPointerLock(); if (p && p.catch) p.catch(() => {}); } catch (e) { /* без захвата мыши: крутить взгляд перетаскиванием */ }
    } else if (document.pointerLockElement) {
      try { document.exitPointerLock(); } catch (e) { /* ок */ }
    }
    if (ctx.onZen) ctx.onZen(on);
    render();
  }
  document.addEventListener('pointerlockchange', () => { if (zen && document.pointerLockElement !== ctx.canvas) setZen(false); });
  addEventListener('mousemove', (e) => { if (zen && document.pointerLockElement === ctx.canvas) ctx.lookBy(e.movementX || 0, e.movementY || 0); });

  // ---------- клавиши ----------
  addEventListener('keydown', (e) => {
    if (Dr.isTyping(e.target) || e.repeat) return;
    const a = Dr.keyAction(e);
    if (!a) return;
    if (a.type === 'space') {
      if (mobile()) return;
      e.preventDefault();
      if (e.target && e.target.blur && e.target !== document.body) e.target.blur();
      setZen(!zen);
    } else if (a.type === 'list') toggleList(a.id);
    else openWin(a.id);
  });

  // ---------- проект сменился, время идёт ----------
  function onBoard() {
    chatSub();
    for (const id of st.open) fill(id);
    counters();
    loadMeetings(true);
  }
  setInterval(() => { counters(); for (const id of st.open) if (id === 'meetings' || id === 'online') fill(id); }, 30000);
  render();

  return {
    onBoard, refresh, closeWin,
    /** Esc: сначала выйти из режима «всё спрятано», потом закрыть окно */
    escape() { if (zen) { setZen(false); return true; } return closeWin(); },
    isZen: () => zen,
    state: () => st,
    toggleList, openWin,
    /** Листочки на стене кабинета: те же заметки, что в окне «Заметки» */
    async notes() { await loadDesk(); return data.desk.notes; },
    /** Доска на стене кабинета: тот же список, что в шторке «Мои задачи» */
    myTasks: () => lists.mine || [],
  };
}
