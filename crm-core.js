// =====================================================================
// Blocko — CRM проекта. Общее ядро для окна CRM (crm.html) и вкладки на доске (board.html).
//
// Данные (Firestore):
//   boards/{b}/crms/{crm}                    — CRM: этапы, доступ, вкладка на доске
//   boards/{b}/crms/{crm}/clients/{id}       — клиенты (сделки)
//   boards/{b}/crms/{crm}/clients/{id}/events/{e} — история: заметки, звонки, этапы
// Роли в CRM: admin · edit · own (только свои клиенты) · view. Владелец проекта — всегда admin.
//
// Лучшее из CRM-систем: у каждого клиента есть «следующий шаг» (Pipedrive), клиент без движения
// «застывает» (Pipedrive rotting), сделку закрывают «успех / отказ» с причиной (amoCRM),
// менеджер видит только своих (amo / Bitrix), быстрая карточка вместо огромных форм.
// =====================================================================
(function () {
  'use strict';

  // ---------- справочники ----------
  const COLORS = {
    slate: '#64748b', blue: '#3b82f6', violet: '#8b5cf6', amber: '#f59e0b',
    cyan: '#06b6d4', pink: '#ec4899', emerald: '#10b981', rose: '#f43f5e',
  };
  const TEMPLATES = {
    sales: {
      label: 'Продажи и услуги', icon: 'briefcase', hint: 'Заявки, переговоры, договорённости — для агентств, студий, B2B',
      stages: [['Новая заявка', 'slate'], ['Связались', 'blue'], ['Встреча / КП', 'violet'], ['Переговоры', 'amber'], ['Успех', 'emerald', 'won'], ['Отказ', 'rose', 'lost']],
    },
    orders: {
      label: 'Заказы', icon: 'shopping-bag', hint: 'Интернет-магазин, Instagram, маркетплейсы — от заказа до доставки',
      stages: [['Новый заказ', 'slate'], ['Подтверждён', 'blue'], ['Оплачен', 'violet'], ['Отправлен', 'cyan'], ['Выполнен', 'emerald', 'won'], ['Отменён', 'rose', 'lost']],
    },
    booking: {
      label: 'Запись клиентов', icon: 'calendar-check', hint: 'Салоны, клиники, мастера, курсы — заявка, запись, визит',
      stages: [['Заявка', 'slate'], ['Записан', 'blue'], ['Подтвердил', 'violet'], ['Пришёл', 'emerald', 'won'], ['Не пришёл', 'rose', 'lost']],
    },
  };
  const ROLES = {
    admin: ['Администратор', 'Всё: клиенты, этапы, доступ'],
    edit: ['Менеджер', 'Все клиенты, без настроек'],
    own: ['Менеджер · свои', 'Видит и ведёт только своих клиентов'],
    view: ['Наблюдатель', 'Только смотрит'],
  };
  const SOURCES = ['Сайт', 'Instagram', 'Facebook', 'Telegram', 'Рекомендация', 'Звонок', 'Реклама', 'Маркетплейс', 'Другое'];
  const CUR = { UAH: '₴', USD: '$', EUR: '€', PLN: 'zł' };
  const EVENT = {
    note: ['sticky-note', 'Заметка'], call: ['phone', 'Звонок'], meet: ['users', 'Встреча'],
    stage: ['git-commit-horizontal', 'Этап'], created: ['sparkles', 'Создан'], step: ['check-circle-2', 'Шаг выполнен'],
  };
  const DAY = 864e5;

  // ---------- утилиты ----------
  const E = (s) => (typeof esc === 'function' ? esc(s) : String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])));
  const icon = (n, c = 'w-4 h-4') => `<i data-lucide="${n}" class="${c}"></i>`;
  const icons = (root) => { if (typeof lucide !== 'undefined') lucide.createIcons(root ? { root } : undefined); };
  const plural = (n, a, b, c) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? b : c; };
  const rid = (p) => `${p}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`;
  const money = (n, cur) => `${Math.round(Number(n) || 0).toLocaleString('ru-RU')} ${CUR[cur] || '₴'}`;
  const short = (n, cur) => { n = Number(n) || 0; const s = n >= 1e6 ? `${(n / 1e6).toFixed(n >= 1e7 ? 0 : 1).replace('.', ',')} млн` : n >= 1e4 ? `${Math.round(n / 1e3)} тыс` : Math.round(n).toLocaleString('ru-RU'); return `${s} ${CUR[cur] || '₴'}`; };
  const dayStart = (t) => { const d = new Date(t); d.setHours(0, 0, 0, 0); return d.getTime(); };
  const when = (t) => {
    if (!t) return '';
    const d = dayStart(t) - dayStart(Date.now());
    const hm = new Date(t).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' });
    const hasTime = hm !== '00:00';
    if (d === 0) return hasTime ? `сегодня ${hm}` : 'сегодня';
    if (d === DAY) return hasTime ? `завтра ${hm}` : 'завтра';
    if (d === -DAY) return 'вчера';
    return new Date(t).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) + (hasTime ? ` ${hm}` : '');
  };
  const ago = (t) => { const d = Math.floor((Date.now() - t) / DAY); return d <= 0 ? 'сегодня' : d === 1 ? 'вчера' : `${d} ${plural(d, 'день', 'дня', 'дней')} назад`; };
  const telHref = (p) => `tel:${String(p).replace(/[^\d+]/g, '')}`;
  function messengerHref(m) {
    m = String(m || '').trim();
    if (!m) return '';
    if (/^https?:\/\//i.test(m)) return typeof safeUrl === 'function' ? safeUrl(m) : m;
    if (m.startsWith('@')) return `https://t.me/${encodeURIComponent(m.slice(1))}`;
    return '';
  }
  const toast = (t, m, ic = 'info', c = 'text-blue-500', bg = 'bg-blue-50') => {
    if (typeof showSystemToast === 'function') return showSystemToast(t, m, ic, c, bg);
    const el = document.createElement('div');
    el.className = 'crm-toast';
    el.innerHTML = `<b>${E(t)}</b><span>${E(m)}</span>`;
    document.body.appendChild(el);
    setTimeout(() => el.classList.add('on'), 10);
    setTimeout(() => { el.classList.remove('on'); setTimeout(() => el.remove(), 300); }, 3200);
    return null;
  };

  function avatar(user, size = 24) {
    const name = (user && user.name) || '?';
    const src = user && (user.customAvatar || user.avatar);
    const url = src && typeof safeUrl === 'function' ? safeUrl(src) : '';
    const ini = name.split(/\s+/).map((p) => p[0]).join('').slice(0, 2).toUpperCase() || '?';
    let h = 0; for (const ch of name) h = (h * 31 + ch.charCodeAt(0)) >>> 0;
    const bg = ['#3b82f6', '#8b5cf6', '#10b981', '#f59e0b', '#ec4899', '#06b6d4', '#f43f5e', '#6366f1'][h % 8];
    return url
      ? `<img src="${E(url)}" alt="" title="${E(name)}" class="crm-av" style="width:${size}px;height:${size}px" referrerpolicy="no-referrer" loading="lazy">`
      : `<span class="crm-av" title="${E(name)}" style="width:${size}px;height:${size}px;background:${bg};font-size:${Math.round(size * 0.4)}px">${E(ini)}</span>`;
  }

  // ---------- ссылки на данные ----------
  const ref = {
    crms: (b) => db.collection('boards').doc(b).collection('crms'),
    crm: (b, c) => ref.crms(b).doc(c),
    clients: (b, c) => ref.crm(b, c).collection('clients'),
    events: (b, c, id) => ref.clients(b, c).doc(id).collection('events'),
  };
  // Вкладка CRM на доске: элемент boards/{b}.spaces = { id, name, type: 'crm', crmId }.
  // Меняем через транзакцию — работает и из окна CRM, и с доски, не затирая чужие правки вкладок.
  function tabHooks(boardId) {
    const bref = db.collection('boards').doc(boardId);
    const tx = (fn) => db.runTransaction(async (t) => {
      const d = await t.get(bref);
      const data = (d && d.data && d.data()) || {};
      const spaces = (Array.isArray(data.spaces) && data.spaces.length ? data.spaces : [{ id: 'default', name: 'Главная' }]).map((x) => ({ ...x }));
      const out = fn(spaces);
      t.update(bref, { spaces });
      return out;
    });
    return {
      addTab: (name, crmId) => tx((sp) => {
        const ex = sp.find((x) => x.type === 'crm' && x.crmId === crmId);
        if (ex) return ex.id;
        const id = `space_crm_${Date.now().toString(36)}`;
        sp.push({ id, name: String(name).slice(0, 60), type: 'crm', crmId });
        return id;
      }),
      removeTab: (spaceId) => tx((sp) => { const i = sp.findIndex((x) => x.id === spaceId); if (i >= 0 && sp.length > 1) sp.splice(i, 1); }),
      renameTab: (spaceId, name) => tx((sp) => { const x = sp.find((y) => y.id === spaceId); if (x) x.name = String(name).slice(0, 60); }),
    };
  }
  const hasTab = (board, crm) => !!(crm && crm.spaceId && ((board && board.spaces) || []).some((x) => x.id === crm.spaceId));
  const tabFail = (e) => toast('Вкладка не изменилась', e && e.code === 'permission-denied' ? 'Вкладками проекта управляют владелец и редакторы.' : 'Проверьте интернет и попробуйте ещё раз.', 'alert-circle', 'text-amber-500', 'bg-amber-50');

  const roleOf = (crm, uid) => (crm && crm.access && crm.access[uid]) || '';
  const can = {
    see: (r) => !!r,
    write: (r) => r === 'admin' || r === 'edit' || r === 'own',
    admin: (r) => r === 'admin',
  };
  const stageById = (crm, id) => (crm.stages || []).find((s) => s.id === id) || (crm.stages || [])[0];
  const openStages = (crm) => (crm.stages || []).filter((s) => !s.kind);

  // =====================================================================
  // Сессия: одна открытая CRM (живые данные + ререндер подписчиков)
  // =====================================================================
  function session(opts) {
    const s = {
      boardId: opts.boardId, uid: opts.uid, board: opts.board || {}, crmId: opts.crmId,
      crm: null, clients: [], ready: false, error: null, subs: new Set(), unsub: [],
      q: '', owner: '', // фильтры
    };
    s.role = () => roleOf(s.crm, s.uid);
    s.users = () => (s.board && s.board.users) || {};
    s.user = (id) => s.users()[id] || { name: 'Участник' };
    s.emit = () => s.subs.forEach((f) => { try { f(s); } catch (e) { console.error(e); } });
    s.on = (f) => { s.subs.add(f); return () => s.subs.delete(f); };
    s.visible = () => {
      const q = s.q.trim().toLowerCase();
      return s.clients.filter((c) => (!s.owner || c.ownerId === s.owner)
        && (!q || `${c.name} ${c.company || ''} ${c.phone || ''} ${c.email || ''} ${(c.tags || []).join(' ')}`.toLowerCase().includes(q)));
    };
    s.start = () => {
      s.stop();
      s.unsub.push(ref.crm(s.boardId, s.crmId).onSnapshot((d) => {
        if (!d.exists) { s.crm = null; s.error = 'gone'; s.emit(); return; }
        const before = s.role();
        s.crm = { id: d.id, ...d.data() };
        if (before !== s.role()) watchClients();
        s.emit();
      }, (err) => { s.error = err && err.code === 'permission-denied' ? 'denied' : 'error'; s.emit(); }));
    };
    let clientsUnsub = null;
    function watchClients() {
      if (clientsUnsub) clientsUnsub();
      const r = s.role();
      if (!r) { s.clients = []; s.ready = true; return; }
      let q = ref.clients(s.boardId, s.crmId);
      if (r === 'own') q = q.where('ownerId', '==', s.uid);
      clientsUnsub = q.onSnapshot((snap) => {
        s.clients = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
        s.ready = true;
        s.emit();
      }, (err) => { console.error('crm clients', err); s.ready = true; s.error = 'clients'; s.emit(); });
    }
    s.stop = () => { s.unsub.forEach((f) => f()); s.unsub = []; if (clientsUnsub) clientsUnsub(); clientsUnsub = null; };

    // ----- изменения -----
    // Вебхук CRM: сервер сам решает, о чём сообщить (новый клиент, смена этапа, успех, отказ)
    const fireHook = (clientId) => {
      if (!(s.crm && s.crm.modules && s.crm.modules.hooks) || typeof BlockoAPI === 'undefined') return;
      BlockoAPI.call('crmHookFire', { boardId: s.boardId, crmId: s.crmId, clientId }).catch((er) => console.warn('[crm hook]', er));
    };
    s.saveClient = async (id, patch, log) => {
      const now = Date.now();
      const r = ref.clients(s.boardId, s.crmId);
      if (!id) {
        const crm = s.crm;
        const stage = patch.stage || (openStages(crm)[0] || crm.stages[0]).id;
        const inStage = s.clients.filter((c) => c.stage === stage);
        const doc = {
          name: '', company: '', phone: '', email: '', messenger: '', amount: 0, source: '', tags: [], note: '',
          ownerId: s.uid, nextStep: null, ...patch,
          stage, order: inStage.length ? Math.min(...inStage.map((c) => Number(c.order) || 0)) - 1 : 0,
          createdAt: now, createdBy: s.uid, updatedAt: now, stageAt: now, lastActivityAt: now,
        };
        if (s.role() === 'own') doc.ownerId = s.uid;
        const nid = rid('cl_');
        await r.doc(nid).set(doc);
        addEvent(nid, { type: 'created', text: patch.source ? `Источник: ${patch.source}` : '' });
        fireHook(nid);
        return nid;
      }
      const cur = s.clients.find((c) => c.id === id) || {};
      const upd = { ...patch, updatedAt: now };
      if (patch.stage && patch.stage !== cur.stage) {
        upd.stageAt = now; upd.lastActivityAt = now;
        const st = stageById(s.crm, patch.stage);
        upd.closedAt = st && st.kind ? now : null;
        addEvent(id, { type: 'stage', from: cur.stage || '', to: patch.stage, text: patch.lostReason ? `Причина: ${patch.lostReason}` : '' });
      }
      if (log) upd.lastActivityAt = now;
      // локально сразу — интерфейс не ждёт сеть
      Object.assign(cur, upd);
      s.emit();
      await r.doc(id).update(upd);
      if (upd.stageAt) fireHook(id);
      return id;
    };
    s.moveClient = (id, stage, order) => s.saveClient(id, { stage, order });
    s.deleteClient = async (id) => {
      const evs = await ref.events(s.boardId, s.crmId, id).get().catch(() => null);
      if (evs && !evs.empty) { const b = db.batch(); evs.docs.forEach((d) => b.delete(d.ref)); await b.commit().catch(() => {}); }
      await ref.clients(s.boardId, s.crmId).doc(id).delete();
    };
    function addEvent(clientId, ev) {
      return ref.events(s.boardId, s.crmId, clientId).doc(rid('ev_')).set({ text: '', ...ev, by: s.uid, at: Date.now() }).catch((e) => console.warn('crm event', e));
    }
    s.addEvent = async (clientId, ev) => { await addEvent(clientId, ev); const c = s.clients.find((x) => x.id === clientId); if (c) { await ref.clients(s.boardId, s.crmId).doc(clientId).update({ lastActivityAt: Date.now(), updatedAt: Date.now() }).catch(() => {}); } };
    s.saveCrm = (patch) => ref.crm(s.boardId, s.crmId).update({ ...patch, updatedAt: Date.now() });
    return s;
  }

  // ---------- метрики ----------
  function stats(s) {
    const crm = s.crm;
    const list = s.visible();
    const byStage = {};
    (crm.stages || []).forEach((st) => { byStage[st.id] = { n: 0, sum: 0 }; });
    list.forEach((c) => { const b = byStage[c.stage] || (byStage[c.stage] = { n: 0, sum: 0 }); b.n++; b.sum += Number(c.amount) || 0; });
    const won = new Set((crm.stages || []).filter((x) => x.kind === 'won').map((x) => x.id));
    const lost = new Set((crm.stages || []).filter((x) => x.kind === 'lost').map((x) => x.id));
    const open = list.filter((c) => !won.has(c.stage) && !lost.has(c.stage));
    const monthStart = (() => { const d = new Date(); d.setDate(1); d.setHours(0, 0, 0, 0); return d.getTime(); })();
    const wonMonth = list.filter((c) => won.has(c.stage) && (c.closedAt || c.stageAt || 0) >= monthStart);
    const closed = list.filter((c) => won.has(c.stage) || lost.has(c.stage));
    const wonAll = list.filter((c) => won.has(c.stage));
    const overdue = open.filter((c) => c.nextStep && c.nextStep.at && c.nextStep.at < dayStart(Date.now()));
    const noStep = open.filter((c) => !c.nextStep || !c.nextStep.text);
    const rot = Number(crm.rotDays) || 14;
    const stale = open.filter((c) => Date.now() - (c.lastActivityAt || c.updatedAt || c.createdAt || 0) > rot * DAY);
    return {
      byStage, open, openSum: open.reduce((a, c) => a + (Number(c.amount) || 0), 0),
      wonMonth, wonMonthSum: wonMonth.reduce((a, c) => a + (Number(c.amount) || 0), 0),
      conv: closed.length ? Math.round(wonAll.length / closed.length * 100) : null,
      avg: wonAll.length ? wonAll.reduce((a, c) => a + (Number(c.amount) || 0), 0) / wonAll.length : 0,
      overdue, noStep, stale, total: list.length,
    };
  }

  // Быстрая связь прямо с карточки в воронке: звонок, WhatsApp, Telegram, почта
  function quickContacts(c) {
    const btn = (href, ic, title, ext) => `<a class="crm-qc" href="${E(href)}" ${ext ? 'target="_blank" rel="noopener"' : ''} title="${E(title)}" aria-label="${E(title)}">${icon(ic, 'w-3.5 h-3.5')}</a>`;
    const out = [];
    const digits = String(c.phone || '').replace(/\D/g, '');
    if (digits.length >= 7) {
      out.push(btn(telHref(c.phone), 'phone', `Позвонить: ${c.phone}`));
      out.push(btn(`https://wa.me/${digits}`, 'message-circle', 'Написать в WhatsApp', true));
    }
    const msg = String(c.messenger || '').trim();
    if (msg.startsWith('@')) out.push(btn(`https://t.me/${encodeURIComponent(msg.slice(1))}`, 'send', `Telegram ${msg}`, true));
    if (!digits && c.email) out.push(btn(`mailto:${c.email}`, 'mail', `Написать: ${c.email}`));
    return out.length ? `<span class="crm-qcs">${out.join('')}</span>` : '';
  }

  // =====================================================================
  // Карточка клиента в воронке
  // =====================================================================
  function clientCard(s, c) {
    const crm = s.crm;
    const st = stageById(crm, c.stage);
    const closed = st && st.kind;
    const ns = c.nextStep && c.nextStep.text ? c.nextStep : null;
    const today = dayStart(Date.now());
    const late = ns && ns.at && ns.at < today;
    const isToday = ns && ns.at && dayStart(ns.at) === today;
    const rot = Number(crm.rotDays) || 14;
    const stale = !closed && Date.now() - (c.lastActivityAt || c.updatedAt || c.createdAt || 0) > rot * DAY;
    const owner = s.user(c.ownerId);
    return `<div class="crm-card ${closed ? 'is-closed' : ''}" data-crm-client="${E(c.id)}" tabindex="0" role="button" aria-label="${E(c.name)}">
      <div class="crm-card__top">
        <b class="crm-card__name">${E(c.name)}</b>
        ${stale ? '<span class="crm-dot" title="Без движения больше двух недель"></span>' : ''}
      </div>
      ${c.company ? `<div class="crm-card__co">${E(c.company)}</div>` : ''}
      ${Number(c.amount) ? `<div class="crm-card__sum">${money(c.amount, crm.currency)}</div>` : ''}
      ${closed ? '' : ns
        ? `<div class="crm-step ${late ? 'is-late' : isToday ? 'is-today' : ''}">${icon(late ? 'alarm-clock' : 'arrow-right-circle', 'w-3.5 h-3.5')}<span>${E(ns.text)}</span>${ns.at ? `<em>${E(when(ns.at))}</em>` : ''}</div>`
        : '<div class="crm-step is-none">' + icon('circle-dashed', 'w-3.5 h-3.5') + '<span>Нет следующего шага</span></div>'}
      <div class="crm-card__foot">
        ${(c.tags || []).slice(0, 2).map((t) => `<span class="crm-tag">${E(t)}</span>`).join('')}
        <span class="flex-1"></span>
        ${quickContacts(c)}
        ${avatar(owner, 20)}
      </div>
    </div>`;
  }

  // =====================================================================
  // Воронка (канбан). compact — вкладка на доске
  // =====================================================================
  // Скелетон, пока клиенты грузятся: серые карточки вместо «Пусто»
  const skCard = (i) => `<div class="crm-sk-card" aria-hidden="true"><span class="bl-sk" style="height:13px;width:${[78, 60, 70][i % 3]}%"></span><span class="bl-sk" style="height:10px;width:42%;margin-top:8px"></span></div>`;
  function skTable() {
    return `<div class="crm-tablewrap" aria-busy="true"><table class="crm-table"><tbody>${[64, 48, 72, 56, 40].map((w) => `<tr aria-hidden="true"><td><span class="bl-sk" style="height:13px;width:${w}%"></span></td><td><span class="bl-sk" style="height:13px;width:60%"></span></td><td><span class="bl-sk" style="height:13px;width:50%"></span></td><td><span class="bl-sk" style="height:13px;width:70%"></span></td></tr>`).join('')}</tbody></table></div>`;
  }

  function pipelineHtml(s, opts = {}) {
    const crm = s.crm;
    const st = stats(s);
    const list = s.visible();
    const w = can.write(s.role());
    return `<div class="crm-pipe ${opts.compact ? 'is-compact' : ''}">${(crm.stages || []).map((stage) => {
      const items = list.filter((c) => c.stage === stage.id).sort((a, b) => (Number(a.order) || 0) - (Number(b.order) || 0) || (b.updatedAt || 0) - (a.updatedAt || 0));
      const b = st.byStage[stage.id] || { n: 0, sum: 0 };
      const color = COLORS[stage.color] || COLORS.slate;
      return `<section class="crm-col ${stage.kind ? `is-${stage.kind}` : ''}" style="--c:${color}" data-stage="${E(stage.id)}">
        <header class="crm-col__head">
          <span class="crm-col__dot"></span><b>${E(stage.name)}</b><span class="crm-col__n">${b.n}</span>
          ${stage.kind === 'won' ? icon('trophy', 'w-3.5 h-3.5 text-emerald-500') : stage.kind === 'lost' ? icon('x-circle', 'w-3.5 h-3.5 text-rose-500') : ''}
        </header>
        <div class="crm-col__sum">${b.sum ? short(b.sum, crm.currency) : '&nbsp;'}</div>
        <div class="crm-col__list" data-stage-list="${E(stage.id)}">${!s.ready ? Array.from({ length: stage.kind ? 1 : 2 + (idxOf(crm, stage.id) % 2) }, (_, i) => skCard(i + idxOf(crm, stage.id))).join('') : `${items.map((c) => clientCard(s, c)).join('')}${!items.length ? `<div class="crm-col__empty">${stage.kind ? 'Перетащите сюда' : 'Пусто'}</div>` : ''}`}</div>
        ${w && !stage.kind ? `<button type="button" class="crm-col__add" data-crm-add="${E(stage.id)}">${icon('plus', 'w-4 h-4')}Клиент</button>` : ''}
      </section>`;
    }).join('')}</div>`;
  }

  function bindPipeline(s, root) {
    if (!root || typeof Sortable === 'undefined' || !can.write(s.role())) return [];
    const touch = window.matchMedia('(pointer: coarse)').matches;
    return [...root.querySelectorAll('[data-stage-list]')].map((el) => new Sortable(el, {
      group: `crm-${s.crmId}`, animation: 160, draggable: '.crm-card',
      ghostClass: 'crm-ghost', chosenClass: 'crm-chosen', dragClass: 'crm-drag',
      forceFallback: true, fallbackOnBody: true, fallbackTolerance: 5,
      delay: 380, delayOnTouchOnly: true, touchStartThreshold: 8, supportPointer: false,
      scroll: true, scrollSensitivity: 90, bubbleScroll: true,
      onStart: () => { s.dragging = true; document.body.classList.add('crm-dragging'); },
      onEnd: (ev) => {
        s.dragging = false;
        document.body.classList.remove('crm-dragging');
        const id = ev.item.dataset.crmClient;
        const to = ev.to.dataset.stageList;
        const sib = [...ev.to.querySelectorAll('.crm-card')].map((x) => x.dataset.crmClient);
        const i = sib.indexOf(id);
        const ord = (cid) => { const c = s.clients.find((x) => x.id === cid); return c ? Number(c.order) || 0 : 0; };
        const prev = i > 0 ? ord(sib[i - 1]) : null, next = i < sib.length - 1 ? ord(sib[i + 1]) : null;
        const order = prev == null && next == null ? 0 : prev == null ? next - 1 : next == null ? prev + 1 : (prev + next) / 2;
        const cur = s.clients.find((x) => x.id === id);
        const st = stageById(s.crm, to);
        if (cur && cur.stage !== to && st && st.kind === 'lost') {
          askLost(s, id, (reason) => s.saveClient(id, { stage: to, order, lostReason: reason }).catch(fail));
          return;
        }
        if (cur && cur.stage !== to && st && st.kind === 'won' && typeof fireConfetti === 'function') fireConfetti();
        s.moveClient(id, to, order).catch(fail);
        if (navigator.vibrate) navigator.vibrate(8);
      },
    }));
  }
  const fail = (e) => { console.error(e); toast('Не сохранилось', e && e.code === 'permission-denied' ? 'Нет прав на это действие.' : 'Проверьте интернет и попробуйте ещё раз.', 'alert-circle', 'text-red-500', 'bg-red-50'); };

  // =====================================================================
  // Окна: общее основание
  // =====================================================================
  function sheet({ title, body, foot, wide, side, onMount, onClose }) {
    const el = document.createElement('div');
    el.className = `crm-sheet ${side ? 'is-side' : ''}`;
    el.innerHTML = `<div class="crm-sheet__back" data-x></div>
      <div class="crm-sheet__box ${wide ? 'is-wide' : ''}" role="dialog" aria-modal="true" aria-label="${E(title || '')}">
        ${title != null ? `<header class="crm-sheet__head"><h2>${title}</h2><button type="button" class="crm-ibtn" data-x aria-label="Закрыть">${icon('x', 'w-5 h-5')}</button></header>` : ''}
        <div class="crm-sheet__body">${body}</div>
        ${foot ? `<footer class="crm-sheet__foot">${foot}</footer>` : ''}
      </div>`;
    document.body.appendChild(el);
    icons(el);
    requestAnimationFrame(() => el.classList.add('on'));
    const close = () => {
      if (el.dataset.closing) return;
      el.dataset.closing = '1';
      el.classList.remove('on');
      document.removeEventListener('keydown', onKey, true);
      setTimeout(() => el.remove(), 220);
      if (onClose) onClose();
    };
    const onKey = (e) => { if (e.key === 'Escape' && el === [...document.querySelectorAll('.crm-sheet')].pop()) { e.preventDefault(); e.stopPropagation(); close(); } };
    document.addEventListener('keydown', onKey, true);
    el.addEventListener('click', (e) => { if (e.target.closest('[data-x]')) close(); });
    el.close = close;
    if (onMount) onMount(el, close);
    return el;
  }
  const field = (label, html, hint) => `<label class="crm-field"><span>${label}</span>${html}${hint ? `<small>${hint}</small>` : ''}</label>`;
  const input = (name, val, attrs = '') => `<input class="crm-in" name="${name}" value="${E(val == null ? '' : val)}" ${attrs}>`;
  const toLocal = (t) => (t ? new Date(t - new Date(t).getTimezoneOffset() * 6e4).toISOString().slice(0, 16) : '');

  function askLost(s, id, done) {
    sheet({
      title: 'Почему отказ?',
      body: `<div class="crm-chips" data-reasons>${['Дорого', 'Выбрали другого', 'Не актуально', 'Не дозвонились', 'Нет бюджета', 'Другое'].map((r) => `<button type="button" class="crm-chip" data-r="${r}">${r}</button>`).join('')}</div>
        <input class="crm-in mt-3" name="reason" placeholder="Или напишите свою причину" maxlength="200">
        <p class="crm-muted mt-2">Причины отказов видны в сводке — так понятно, что улучшать.</p>`,
      foot: '<button type="button" class="crm-btn" data-x>Отмена</button><button type="button" class="crm-btn is-danger" data-ok>Закрыть сделку</button>',
      onMount: (el, close) => {
        el.querySelectorAll('[data-r]').forEach((b) => b.addEventListener('click', () => { el.querySelector('[name=reason]').value = b.dataset.r; el.querySelectorAll('[data-r]').forEach((x) => x.classList.toggle('on', x === b)); }));
        el.querySelector('[data-ok]').addEventListener('click', () => { done(el.querySelector('[name=reason]').value.trim().slice(0, 200) || 'Без причины'); close(); });
      },
      onClose: () => s.emit(),
    });
  }

  // =====================================================================
  // Быстрое добавление клиента
  // =====================================================================
  function quickAdd(s, stageId, onDone) {
    const crm = s.crm;
    const st = stageId || (openStages(crm)[0] || crm.stages[0]).id;
    sheet({
      title: 'Новый клиент',
      body: `<form class="crm-form" data-f>
        ${field('Имя или название сделки *', input('name', '', 'required maxlength="200" autocomplete="off" placeholder="Анна Коваль · Лендинг для кофейни"'))}
        <div class="crm-grid2">
          ${field('Телефон', input('phone', '', 'type="tel" inputmode="tel" maxlength="60" placeholder="+380…"'))}
          ${field('Email', input('email', '', 'type="email" maxlength="200" placeholder="client@gmail.com"'))}
        </div>
        <div class="crm-grid2">
          ${field(`Сумма, ${CUR[crm.currency] || '₴'}`, input('amount', '', 'inputmode="decimal" placeholder="0"'))}
          ${field('Этап', `<select class="crm-in" name="stage">${(crm.stages || []).filter((x) => !x.kind).map((x) => `<option value="${E(x.id)}" ${x.id === st ? 'selected' : ''}>${E(x.name)}</option>`).join('')}</select>`)}
        </div>
        ${field('Следующий шаг', `<div class="crm-step-in"><input class="crm-in" name="stepText" maxlength="200" placeholder="Позвонить и уточнить детали"><input class="crm-in" type="datetime-local" name="stepAt" value="${toLocal(dayStart(Date.now() + DAY) + 10 * 36e5)}"></div>`)}
        <details class="crm-more"><summary>Компания, источник, мессенджер</summary>
          ${field('Компания', input('company', '', 'maxlength="200"'))}
          <div class="crm-grid2">
            ${field('Источник', `<select class="crm-in" name="source"><option value="">—</option>${SOURCES.map((x) => `<option>${x}</option>`).join('')}</select>`)}
            ${field('Telegram или ссылка', input('messenger', '', 'maxlength="300" placeholder="@username"'))}
          </div>
        </details>
      </form>`,
      foot: '<button type="button" class="crm-btn" data-x>Отмена</button><button type="button" class="crm-btn is-primary" data-save>Добавить</button>',
      onMount: (el, close) => {
        const f = el.querySelector('[data-f]');
        setTimeout(() => f.name.focus(), 60);
        const save = async () => {
          const name = f.name.value.trim();
          if (!name) { f.name.focus(); return; }
          const stepText = f.stepText.value.trim();
          const btn = el.querySelector('[data-save]'); btn.disabled = true;
          try {
            await s.saveClient(null, {
              name, phone: f.phone.value.trim(), email: f.email.value.trim(), company: f.company.value.trim(),
              amount: Math.max(0, Number(String(f.amount.value).replace(/\s/g, '').replace(',', '.')) || 0),
              stage: f.stage.value, source: f.source.value, messenger: f.messenger.value.trim(),
              nextStep: stepText ? { text: stepText, at: f.stepAt.value ? new Date(f.stepAt.value).getTime() : null } : null,
            });
            close();
            toast('Клиент добавлен', name, 'user-plus', 'text-emerald-500', 'bg-emerald-50');
            if (onDone) onDone();
          } catch (e) { btn.disabled = false; fail(e); }
        };
        el.querySelector('[data-save]').addEventListener('click', save);
        f.addEventListener('submit', (e) => { e.preventDefault(); save(); });
        f.addEventListener('keydown', (e) => { if (e.key === 'Enter' && e.target.tagName === 'INPUT') { e.preventDefault(); save(); } });
      },
    });
  }

  // =====================================================================
  // Карточка клиента (боковая панель)
  // =====================================================================
  function openClient(s, id) {
    let evUnsub = null;
    let events = [];
    const el = sheet({
      side: true, title: null,
      body: '<div data-client></div>',
      onMount: () => {},
      onClose: () => { if (evUnsub) evUnsub(); off(); },
    });
    const box = el.querySelector('[data-client]');
    const paint = () => {
      const c = s.clients.find((x) => x.id === id);
      if (!c) { box.innerHTML = '<div class="crm-empty">Клиент удалён или скрыт.</div>'; return; }
      if (box.contains(document.activeElement) && document.activeElement.matches('input,textarea,select')) { paintEvents(); return; }
      box.innerHTML = clientPanel(s, c, events);
      icons(box);
    };
    const paintEvents = () => { const t = box.querySelector('[data-timeline]'); if (t) { const c = s.clients.find((x) => x.id === id); t.innerHTML = timelineHtml(s, c, events); icons(t); } };
    const off = s.on(() => { if (!s.dragging) paint(); });
    evUnsub = ref.events(s.boardId, s.crmId, id).orderBy('at', 'desc').limit(100).onSnapshot((snap) => { events = snap.docs.map((d) => ({ id: d.id, ...d.data() })); paintEvents(); }, () => {});
    paint();
    box.addEventListener('click', (e) => onPanelClick(s, id, e, el));
    box.addEventListener('change', (e) => onPanelChange(s, id, e));
    box.addEventListener('submit', (e) => onPanelSubmit(s, id, e));
    box.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey && e.target.matches('textarea[name=evText]')) { e.preventDefault(); e.target.form.requestSubmit(); } });
    return el;
  }

  function timelineHtml(s, c, events) {
    if (!events.length) return '<div class="crm-muted">История появится здесь: заметки, звонки, смена этапов.</div>';
    return events.map((ev) => {
      const meta = EVENT[ev.type] || EVENT.note;
      let text = E(ev.text || '');
      if (ev.type === 'stage') {
        const a = stageById(s.crm, ev.from), b = stageById(s.crm, ev.to);
        text = `${a && ev.from ? `${E(a.name)} → ` : ''}<b>${E(b ? b.name : ev.to)}</b>${ev.text ? `<br><span class="crm-muted">${E(ev.text)}</span>` : ''}`;
      }
      if (ev.type === 'created') text = `Клиент добавлен${ev.text ? ` · ${E(ev.text)}` : ''}`;
      return `<div class="crm-ev is-${E(ev.type)}"><span class="crm-ev__ic">${icon(meta[0], 'w-3.5 h-3.5')}</span><div class="crm-ev__b"><div class="crm-ev__meta"><b>${E(s.user(ev.by).name)}</b><span>${E(when(ev.at))}</span></div><div class="crm-ev__t">${text.replace(/\n/g, '<br>')}</div></div></div>`;
    }).join('');
  }

  function clientPanel(s, c, events) {
    const crm = s.crm;
    const r = s.role();
    const w = can.write(r);
    const st = stageById(crm, c.stage);
    const ns = c.nextStep && c.nextStep.text ? c.nextStep : null;
    const late = ns && ns.at && ns.at < dayStart(Date.now());
    const msg = messengerHref(c.messenger);
    const members = Object.keys(crm.access || {}).filter((u) => crm.access[u] !== 'view');
    const dis = w ? '' : 'disabled';
    return `<div class="crm-cp">
      <div class="crm-cp__head">
        <div class="min-w-0 flex-1">
          <input class="crm-cp__name" name="name" value="${E(c.name)}" maxlength="200" ${dis} aria-label="Имя клиента">
          <input class="crm-cp__co" name="company" value="${E(c.company || '')}" maxlength="200" placeholder="${w ? 'Компания' : ''}" ${dis} aria-label="Компания">
        </div>
        <button type="button" class="crm-ibtn" data-x aria-label="Закрыть">${icon('x', 'w-5 h-5')}</button>
      </div>
      <div class="crm-stages" role="group" aria-label="Этап">${(crm.stages || []).filter((x) => !x.kind).map((x) => `<button type="button" class="crm-stage ${x.id === c.stage ? 'on' : ''} ${idxOf(crm, x.id) < idxOf(crm, c.stage) && !(st && st.kind === 'lost') ? 'past' : ''}" style="--c:${COLORS[x.color] || COLORS.slate}" data-set-stage="${E(x.id)}" ${dis} title="${E(x.name)}"><span>${E(x.name)}</span></button>`).join('')}</div>
      ${st && st.kind ? `<div class="crm-closed is-${st.kind}">${icon(st.kind === 'won' ? 'trophy' : 'x-circle', 'w-4 h-4')}<span>${st.kind === 'won' ? 'Сделка успешна' : `Отказ${c.lostReason ? `: ${E(c.lostReason)}` : ''}`}${c.closedAt ? ` · ${E(when(c.closedAt))}` : ''}</span>${w ? '<button type="button" data-reopen>Вернуть в работу</button>' : ''}</div>`
        : w ? `<div class="crm-close-btns"><button type="button" class="crm-btn is-won" data-win>${icon('trophy', 'w-4 h-4')}Успех</button><button type="button" class="crm-btn is-lost" data-lose>${icon('x', 'w-4 h-4')}Отказ</button></div>` : ''}

      <div class="crm-sum-row">
        <label class="crm-sum"><span>Сумма</span><input name="amount" inputmode="decimal" value="${Number(c.amount) ? Math.round(Number(c.amount)).toLocaleString('ru-RU') : ''}" placeholder="0" ${dis}><em>${CUR[crm.currency] || '₴'}</em></label>
        <label class="crm-owner"><span>Ответственный</span><select name="ownerId" ${w && r !== 'own' ? '' : 'disabled'}>${members.map((u) => `<option value="${E(u)}" ${u === c.ownerId ? 'selected' : ''}>${E(s.user(u).name)}</option>`).join('')}${members.includes(c.ownerId) ? '' : `<option selected value="${E(c.ownerId || '')}">${E(s.user(c.ownerId).name)}</option>`}</select></label>
      </div>

      ${!(st && st.kind) ? `<section class="crm-next ${late ? 'is-late' : ''}">
        <div class="crm-sec-t">${icon('arrow-right-circle', 'w-4 h-4')}Следующий шаг${late ? '<span class="crm-badge-late">просрочен</span>' : ''}</div>
        ${ns ? `<div class="crm-next__cur"><div class="min-w-0 flex-1"><b>${E(ns.text)}</b>${ns.at ? `<span>${E(when(ns.at))}</span>` : ''}</div>${w ? `<button type="button" class="crm-btn is-primary" data-step-done>${icon('check', 'w-4 h-4')}Сделано</button>` : ''}</div>` : ''}
        ${w ? `<form class="crm-next__form ${ns ? 'hidden' : ''}" data-step-form><input class="crm-in" name="t" maxlength="200" placeholder="Что сделать дальше? Например: отправить КП" value=""><input class="crm-in" type="datetime-local" name="at" value="${toLocal(dayStart(Date.now() + DAY) + 10 * 36e5)}"><div class="crm-quick-dates">${[['Сегодня', 0], ['Завтра', 1], ['Через 3 дня', 3], ['Через неделю', 7]].map(([l, d]) => `<button type="button" data-qd="${d}">${l}</button>`).join('')}</div><button class="crm-btn is-primary">Назначить</button></form>` : ''}
        ${ns && w ? '<button type="button" class="crm-link" data-step-change>Изменить шаг</button>' : ''}
      </section>` : ''}

      <section class="crm-contacts">
        <div class="crm-sec-t">${icon('contact', 'w-4 h-4')}Контакты</div>
        <div class="crm-ct"><span>${icon('phone', 'w-4 h-4')}</span><input name="phone" value="${E(c.phone || '')}" type="tel" inputmode="tel" maxlength="60" placeholder="Телефон" ${dis}>${c.phone ? `<a class="crm-ibtn" href="${E(telHref(c.phone))}" title="Позвонить">${icon('phone-call', 'w-4 h-4')}</a><a class="crm-ibtn" href="https://wa.me/${E(String(c.phone).replace(/\D/g, ''))}" target="_blank" rel="noopener" title="WhatsApp">${icon('message-circle', 'w-4 h-4')}</a><a class="crm-ibtn" href="viber://chat?number=${encodeURIComponent(String(c.phone).replace(/[^\d+]/g, ''))}" title="Viber">${icon('message-square', 'w-4 h-4')}</a>` : ''}</div>
        <div class="crm-ct"><span>${icon('mail', 'w-4 h-4')}</span><input name="email" value="${E(c.email || '')}" type="email" maxlength="200" placeholder="Email" ${dis}>${c.email ? `<a class="crm-ibtn" href="mailto:${E(c.email)}" title="Написать письмо">${icon('send', 'w-4 h-4')}</a>` : ''}</div>
        <div class="crm-ct"><span>${icon('at-sign', 'w-4 h-4')}</span><input name="messenger" value="${E(c.messenger || '')}" maxlength="300" placeholder="Telegram @username или ссылка" ${dis}>${msg ? `<a class="crm-ibtn" href="${E(msg)}" target="_blank" rel="noopener" title="Открыть">${icon('external-link', 'w-4 h-4')}</a>` : ''}</div>
        <div class="crm-ct"><span>${icon('radio', 'w-4 h-4')}</span><select name="source" ${dis}><option value="">Источник не указан</option>${[...new Set([...SOURCES, c.source].filter(Boolean))].map((x) => `<option ${x === c.source ? 'selected' : ''}>${E(x)}</option>`).join('')}</select></div>
        <div class="crm-ct"><span>${icon('tag', 'w-4 h-4')}</span><input name="tags" value="${E((c.tags || []).join(', '))}" maxlength="300" placeholder="Метки через запятую: VIP, опт" ${dis}></div>
      </section>

      <section>
        <div class="crm-sec-t">${icon('align-left', 'w-4 h-4')}Описание</div>
        <textarea class="crm-in crm-note" name="note" maxlength="10000" placeholder="${w ? 'Что важно знать о клиенте: пожелания, договорённости…' : ''}" ${dis}>${E(c.note || '')}</textarea>
      </section>

      <section>
        <div class="crm-sec-t">${icon('history', 'w-4 h-4')}История</div>
        ${w ? `<form class="crm-addev" data-ev-form>
          <div class="crm-seg" data-ev-type>${['note', 'call', 'meet'].map((t, i) => `<button type="button" data-t="${t}" class="${i ? '' : 'on'}">${icon(EVENT[t][0], 'w-3.5 h-3.5')}${EVENT[t][1]}</button>`).join('')}</div>
          <textarea class="crm-in" name="evText" rows="2" maxlength="5000" placeholder="Как прошёл разговор, о чём договорились… Enter — сохранить"></textarea>
        </form>` : ''}
        <div class="crm-timeline" data-timeline>${timelineHtml(s, c, events)}</div>
      </section>

      <div class="crm-cp__meta">Создан ${E(when(c.createdAt))} · ${E(s.user(c.createdBy).name)}${c.stageAt ? ` · на этапе ${E(ago(c.stageAt).replace(' назад', ''))}` : ''}</div>
      ${w ? `<button type="button" class="crm-link is-danger" data-del>${icon('trash-2', 'w-4 h-4')}Удалить клиента</button>` : ''}
    </div>`;
  }
  const idxOf = (crm, id) => (crm.stages || []).findIndex((x) => x.id === id);

  function onPanelChange(s, id, e) {
    const t = e.target;
    if (!t.name || t.closest('[data-step-form],[data-ev-form]')) return;
    const c = s.clients.find((x) => x.id === id);
    if (!c) return;
    let v = t.value;
    if (t.name === 'name') { v = v.trim(); if (!v) { t.value = c.name; return; } }
    if (t.name === 'amount') v = Math.max(0, Number(String(v).replace(/\s/g, '').replace(',', '.')) || 0);
    if (t.name === 'tags') v = v.split(',').map((x) => x.trim()).filter(Boolean).slice(0, 20).map((x) => x.slice(0, 40));
    if (typeof v === 'string') v = v.trim();
    if (JSON.stringify(c[t.name] == null ? '' : c[t.name]) === JSON.stringify(v)) return;
    s.saveClient(id, { [t.name]: v }).catch(fail);
  }
  function onPanelSubmit(s, id, e) {
    e.preventDefault();
    const f = e.target;
    if (f.matches('[data-step-form]')) {
      const text = f.t.value.trim();
      if (!text) { f.t.focus(); return; }
      s.saveClient(id, { nextStep: { text, at: f.at.value ? new Date(f.at.value).getTime() : null } }, true).catch(fail);
      return;
    }
    if (f.matches('[data-ev-form]')) {
      const text = f.evText.value.trim();
      if (!text) return;
      const type = (f.querySelector('[data-ev-type] .on') || {}).dataset?.t || 'note';
      f.evText.value = '';
      s.addEvent(id, { type, text }).catch(fail);
    }
  }
  function onPanelClick(s, id, e, el) {
    const t = e.target;
    const c = s.clients.find((x) => x.id === id);
    if (!c) return;
    const st = t.closest('[data-set-stage]');
    if (st && !st.disabled) { if (st.dataset.setStage !== c.stage) s.saveClient(id, { stage: st.dataset.setStage, lostReason: '' }).catch(fail); return; }
    if (t.closest('[data-win]')) { const w = (s.crm.stages || []).find((x) => x.kind === 'won'); if (w) { s.saveClient(id, { stage: w.id }).catch(fail); if (typeof fireConfetti === 'function') fireConfetti(); } return; }
    if (t.closest('[data-lose]')) { const l = (s.crm.stages || []).find((x) => x.kind === 'lost'); if (l) askLost(s, id, (reason) => s.saveClient(id, { stage: l.id, lostReason: reason }).catch(fail)); return; }
    if (t.closest('[data-reopen]')) { const o = openStages(s.crm); s.saveClient(id, { stage: (o[o.length - 1] || s.crm.stages[0]).id, lostReason: '' }).catch(fail); return; }
    if (t.closest('[data-step-done]')) {
      const ns = c.nextStep;
      s.addEvent(id, { type: 'step', text: ns ? ns.text : '' }).catch(() => {});
      s.saveClient(id, { nextStep: null }, true).then(() => { const f = el.querySelector('[data-step-form]'); if (f) { f.classList.remove('hidden'); f.t.focus(); } }).catch(fail);
      toast('Шаг выполнен', 'Назначьте следующий — так клиент не потеряется.', 'check-circle-2', 'text-emerald-500', 'bg-emerald-50');
      return;
    }
    if (t.closest('[data-step-change]')) { const f = el.querySelector('[data-step-form]'); if (f) { f.classList.remove('hidden'); f.t.value = c.nextStep ? c.nextStep.text : ''; if (c.nextStep && c.nextStep.at) f.at.value = toLocal(c.nextStep.at); f.t.focus(); } return; }
    const qd = t.closest('[data-qd]');
    if (qd) { const f = qd.closest('form'); const d = Number(qd.dataset.qd); const base = dayStart(Date.now() + d * DAY); f.at.value = toLocal(base + (d === 0 ? Math.max(new Date().getHours() + 1, 10) : 10) * 36e5); return; }
    const evt = t.closest('[data-ev-type] [data-t]');
    if (evt) { evt.parentElement.querySelectorAll('[data-t]').forEach((b) => b.classList.toggle('on', b === evt)); evt.closest('form').evText.focus(); return; }
    if (t.closest('[data-del]')) {
      confirmBox('Удалить клиента?', `«${c.name}» и вся его история будут удалены без возврата.`, 'Удалить', () => {
        el.close();
        s.deleteClient(id).then(() => toast('Удалено', c.name, 'trash-2', 'text-red-500', 'bg-red-50')).catch(fail);
      });
    }
  }

  function confirmBox(title, text, okText, fn) {
    sheet({
      title: E(title), body: `<p class="crm-muted" style="font-size:14px">${E(text)}</p>`,
      foot: `<button type="button" class="crm-btn" data-x>Отмена</button><button type="button" class="crm-btn is-danger" data-ok>${E(okText)}</button>`,
      onMount: (el, close) => el.querySelector('[data-ok]').addEventListener('click', () => { close(); fn(); }),
    });
  }

  // =====================================================================
  // Список (таблица)
  // =====================================================================
  function listHtml(s, sort) {
    const crm = s.crm;
    const k = sort || s.sort || 'updatedAt';
    const dir = s.sortDir || -1;
    const val = (c) => (k === 'stage' ? idxOf(crm, c.stage) : k === 'next' ? (c.nextStep && c.nextStep.at) || 9e15 : k === 'name' ? String(c.name).toLowerCase() : Number(c[k]) || 0);
    const list = s.visible().slice().sort((a, b) => (val(a) > val(b) ? 1 : val(a) < val(b) ? -1 : 0) * (k === 'name' || k === 'next' || k === 'stage' ? -dir : dir));
    const th = (key, label, cls = '') => `<th class="${cls}"><button type="button" data-sort="${key}">${label}${k === key ? icon(dir > 0 ? 'arrow-up' : 'arrow-down', 'w-3 h-3') : ''}</button></th>`;
    if (!s.ready) return skTable();
    if (!list.length) return emptyClients(s);
    return `<div class="crm-tablewrap"><table class="crm-table"><thead><tr>${th('name', 'Клиент')}${th('stage', 'Этап')}${th('amount', 'Сумма', 'is-num')}${th('next', 'Следующий шаг')}<th><span>Контакт</span></th><th><span>Ответственный</span></th>${th('updatedAt', 'Изменён')}</tr></thead><tbody>
      ${list.map((c) => {
        const st = stageById(crm, c.stage);
        const ns = c.nextStep && c.nextStep.text ? c.nextStep : null;
        const late = ns && ns.at && ns.at < dayStart(Date.now());
        return `<tr data-crm-client="${E(c.id)}" tabindex="0">
          <td><b>${E(c.name)}</b>${c.company ? `<small>${E(c.company)}</small>` : ''}</td>
          <td><span class="crm-pill" style="--c:${COLORS[st && st.color] || COLORS.slate}">${E(st ? st.name : '—')}</span></td>
          <td class="is-num">${Number(c.amount) ? money(c.amount, crm.currency) : '<span class="crm-muted">—</span>'}</td>
          <td class="${late ? 'is-late' : ''}">${ns ? `${E(ns.text)}${ns.at ? `<small>${E(when(ns.at))}</small>` : ''}` : st && st.kind ? '' : '<span class="crm-warn">нет шага</span>'}</td>
          <td>${E(c.phone || c.email || c.messenger || '')}</td>
          <td><span class="inline-flex items-center gap-2">${avatar(s.user(c.ownerId), 22)}<span class="crm-muted">${E(s.user(c.ownerId).name)}</span></span></td>
          <td class="crm-muted">${E(when(c.updatedAt))}</td>
        </tr>`;
      }).join('')}</tbody></table></div>`;
  }
  function emptyClients(s) {
    return `<div class="crm-empty-big">${icon('users', 'w-8 h-8')}<b>${s.q || s.owner ? 'Никого не нашли' : 'Клиентов пока нет'}</b><span>${s.q || s.owner ? 'Измените поиск или фильтр.' : 'Добавьте первого клиента — дальше Blocko напомнит о каждом следующем шаге.'}</span>${!s.q && can.write(s.role()) ? '<button type="button" class="crm-btn is-primary" data-crm-add="">' + icon('user-plus', 'w-4 h-4') + 'Добавить клиента</button>' : ''}</div>`;
  }

  // =====================================================================
  // Сводка
  // =====================================================================
  function statsHtml(s) {
    if (!s.ready) return `<div class="crm-loading" aria-busy="true"><i></i><i></i><i></i></div>`;
    const crm = s.crm;
    const st = stats(s);
    const max = Math.max(1, ...(crm.stages || []).filter((x) => !x.kind).map((x) => (st.byStage[x.id] || {}).n || 0));
    const reasons = {};
    const lostIds = new Set((crm.stages || []).filter((x) => x.kind === 'lost').map((x) => x.id));
    s.visible().filter((c) => lostIds.has(c.stage)).forEach((c) => { const r = c.lostReason || 'Без причины'; reasons[r] = (reasons[r] || 0) + 1; });
    const kpi = (ic, label, val, hint, tone = '') => `<div class="crm-kpi ${tone}"><div class="crm-kpi__l">${icon(ic, 'w-4 h-4')}${label}</div><div class="crm-kpi__v">${val}</div><div class="crm-kpi__h">${hint || '&nbsp;'}</div></div>`;
    const seen = new Set();
    const attention = [...st.overdue.map((c) => [c, 'Просрочен шаг', 'is-late']), ...st.stale.map((c) => [c, `Без движения ${ago(c.lastActivityAt || c.updatedAt || c.createdAt).replace(' назад', '')}`, 'is-warn']), ...st.noStep.map((c) => [c, 'Нет следующего шага', 'is-warn'])]
      .filter(([c]) => !seen.has(c.id) && seen.add(c.id)).slice(0, 12);
    return `<div class="crm-stats">
      <div class="crm-kpis">
        ${kpi('briefcase', 'В работе', short(st.openSum, crm.currency), `${st.open.length} ${plural(st.open.length, 'клиент', 'клиента', 'клиентов')}`)}
        ${kpi('trophy', 'Успешно в этом месяце', short(st.wonMonthSum, crm.currency), `${st.wonMonth.length} ${plural(st.wonMonth.length, 'сделка', 'сделки', 'сделок')}`, 'is-good')}
        ${kpi('percent', 'Конверсия', st.conv == null ? '—' : `${st.conv}%`, 'успех от закрытых')}
        ${kpi('receipt', 'Средний чек', st.avg ? short(st.avg, crm.currency) : '—', 'по успешным')}
      </div>
      <div class="crm-stats__grid">
        <section class="crm-panel"><h3>Воронка</h3>
          ${(crm.stages || []).filter((x) => !x.kind).map((x) => { const b = st.byStage[x.id] || { n: 0, sum: 0 }; return `<div class="crm-bar" style="--c:${COLORS[x.color] || COLORS.slate}"><span class="crm-bar__l">${E(x.name)}</span><span class="crm-bar__t"><i style="width:${Math.round(b.n / max * 100)}%"></i></span><span class="crm-bar__v">${b.n}${b.sum ? ` · ${short(b.sum, crm.currency)}` : ''}</span></div>`; }).join('')}
        </section>
        <section class="crm-panel"><h3>Требуют внимания <span class="crm-muted">${attention.length || ''}</span></h3>
          ${attention.length ? attention.map(([c, why, tone]) => `<button type="button" class="crm-att" data-crm-client="${E(c.id)}"><b>${E(c.name)}</b><span class="${tone}">${E(why)}</span></button>`).join('') : `<div class="crm-ok">${icon('check-circle-2', 'w-5 h-5')}Все клиенты под контролем</div>`}
        </section>
        ${Object.keys(reasons).length ? `<section class="crm-panel"><h3>Причины отказов</h3>${Object.entries(reasons).sort((a, b) => b[1] - a[1]).map(([r, n]) => `<div class="crm-reason"><span>${E(r)}</span><b>${n}</b></div>`).join('')}</section>` : ''}
      </div>
    </div>`;
  }

  // =====================================================================
  // Настройки CRM: название, этапы, доступ, вкладка на доске, удаление
  // =====================================================================
  function openSettings(s, hooks = {}) {
    const crm = JSON.parse(JSON.stringify(s.crm));
    const tabs = tabHooks(s.boardId);
    if (!hasTab(s.board, crm)) crm.spaceId = null;
    const board = s.board;
    const memberIds = (board.members || Object.keys(board.users || {}));
    const isAdmin = can.admin(s.role());
    // Заявки с сайта: адрес приёма живёт на сервере (crmLeadsGet / crmLeadsSave)
    const api = typeof BlockoAPI !== 'undefined' ? BlockoAPI : null;
    let leads = api ? { loading: true } : { error: 'Приём заявок недоступен на этой странице.' };
    const leadsHtml = () => {
      if (leads.loading) return `<div class="crm-leads"><span class="crm-muted">Загружаем…</span></div>`;
      if (leads.error) return `<div class="crm-leads"><span class="crm-muted">${E(leads.error)}</span></div>`;
      const on = !!leads.enabled;
      const last = leads.lastAt ? ` · последняя ${E(when(leads.lastAt))}` : '';
      return `<div class="crm-leads">
        <label class="crm-toggle"><span><b>Принимать заявки с сайта и сервисов</b><small>Заявки с формы на сайте, из Make, Zapier и других программ сразу становятся клиентами на первом этапе.</small></span><input type="checkbox" class="crm-switch" name="leadsOn" ${on ? 'checked' : ''} ${leads.busy ? 'disabled' : ''}></label>
        ${on && leads.url ? `<div class="crm-leads__url">
          <input class="crm-in" readonly value="${E(leads.url)}" data-leads-url aria-label="Адрес приёма заявок">
          <button type="button" class="crm-btn" data-leads-copy>${icon('copy', 'w-4 h-4')}Копировать</button>
        </div>
        <p class="crm-leads__hint">Отправьте на этот адрес POST-запрос с полями <code>name</code>, <code>phone</code>, <code>email</code>, <code>message</code>. Подходит обычная форма сайта, Make, Zapier, n8n. Остальные поля попадут в заметку клиента.</p>
        ${rulesHtml()}
        <details class="crm-leads__code">
          <summary>${icon('code', 'w-4 h-4')}Готовая форма для сайта</summary>
          <p class="crm-leads__hint">Вставьте этот код на страницу сайта (в Tilda — блок T123 «HTML-код», в WordPress — блок «Произвольный HTML»). После отправки человек увидит «Спасибо», а клиент появится в CRM.</p>
          <textarea class="crm-in" readonly rows="9" data-leads-form aria-label="Код формы">${E(formCode(leads.url))}</textarea>
          <button type="button" class="crm-btn" data-leads-copy-form>${icon('copy', 'w-4 h-4')}Копировать код формы</button>
        </details>
        <details class="crm-leads__code">
          <summary>${icon('plug', 'w-4 h-4')}Своя форма на сайте: Tilda, WordPress</summary>
          <p class="crm-leads__hint"><b>Tilda:</b> Настройки сайта → Формы → Webhook, вставьте адрес выше и отметьте формы. <b>Elementor:</b> в форме добавьте действие Webhook с этим адресом.</p>
          <p class="crm-leads__hint"><b>Любой другой сайт:</b> вставьте строку перед <code>&lt;/body&gt;</code>. Ваши формы будут работать как раньше, а копия каждой заявки с метками UTM придёт в CRM.</p>
          <textarea class="crm-in" readonly rows="2" data-leads-script aria-label="Код скрипта">${E(scriptCode(leads.url))}</textarea>
          <button type="button" class="crm-btn" data-leads-copy-script>${icon('copy', 'w-4 h-4')}Копировать строку</button>
        </details>
        <details class="crm-leads__code">
          <summary>${icon('workflow', 'w-4 h-4')}Make, Zapier, n8n, реклама Facebook и Instagram</summary>
          <p class="crm-leads__hint">Везде один шаг: сервис отправляет POST-запрос в формате JSON на адрес выше. Поля: <code>name</code>, <code>phone</code>, <code>email</code>, <code>message</code>, <code>source</code>. Любые другие поля попадут в заметку клиента.</p>
          <ol class="crm-leads__steps">
            <li><b>Make:</b> после нужного триггера добавьте модуль HTTP → «Make a request». Method POST, Body type Raw, Content type JSON, в Request content сопоставьте поля.</li>
            <li><b>Zapier:</b> действие «Webhooks by Zapier» → POST. Вставьте адрес в URL, Payload Type json, в Data добавьте name, phone, email.</li>
            <li><b>n8n:</b> узел HTTP Request, Method POST, Send Body → JSON с теми же полями.</li>
            <li><b>Реклама Facebook и Instagram (Lead Ads):</b> в Make или Zapier выберите триггер «Facebook Lead Ads — новый лид», дальше как выше. В поле <code>source</code> напишите <code>Facebook</code> или <code>Instagram</code>, тогда источник у клиента будет правильный.</li>
            <li><b>Google Формы и другие сервисы:</b> через тот же Make или Zapier: триггер «новый ответ», действие POST на этот адрес.</li>
          </ol>
          <p class="crm-leads__hint">Отправьте одну тестовую заявку: клиент появится в воронке, а счётчик ниже вырастет.</p>
        </details>
        <div class="crm-leads__meta"><span>Принято заявок: ${Number(leads.count) || 0}${last}</span><button type="button" class="crm-link" data-leads-rotate ${leads.busy ? 'disabled' : ''}>${icon('refresh-cw', 'w-4 h-4')}Сменить адрес</button></div>` : ''}
      </div>`;
    };
    // Готовая форма для сайта: обычный HTML без скриптов, отправляет заявку прямо в эту CRM
    const formCode = (url) => `<form class="blocko-lead" action="${url}" method="POST" accept-charset="UTF-8">
  <input name="name" placeholder="Ваше имя" required>
  <input name="phone" type="tel" placeholder="Телефон" required>
  <input name="email" type="email" placeholder="Email">
  <textarea name="message" rows="3" placeholder="Сообщение"></textarea>
  <input name="_gotcha" tabindex="-1" autocomplete="off" aria-hidden="true" style="position:absolute;left:-9999px">
  <button type="submit">Отправить заявку</button>
</form>
<style>
.blocko-lead{display:flex;flex-direction:column;gap:10px;max-width:420px;font:15px system-ui,sans-serif}
.blocko-lead input,.blocko-lead textarea{padding:12px 14px;border:1px solid #d4d4d8;border-radius:12px;font:inherit}
.blocko-lead button{padding:12px 16px;border:0;border-radius:12px;background:#2563eb;color:#fff;font:inherit;font-weight:600;cursor:pointer}
</style>`;
    // Вебхук: CRM сама сообщает другим сервисам о новых клиентах и сменах этапа
    let hook = api ? { loading: true } : { error: 'Вебхуки недоступны на этой странице.' };
    const hookHtml = () => {
      if (hook.loading) return `<div class="crm-leads"><span class="crm-muted">Загружаем…</span></div>`;
      if (hook.error) return `<div class="crm-leads"><span class="crm-muted">${E(hook.error)}</span></div>`;
      const dis = hook.busy ? 'disabled' : '';
      const st = hook.lastAt
        ? (hook.lastError || !(hook.lastStatus >= 200 && hook.lastStatus < 300)
          ? `<span class="crm-hook__bad">${icon('alert-circle', 'w-4 h-4')}Последняя отправка ${E(when(hook.lastAt))}: ${E(hook.lastError || `ответ ${hook.lastStatus}`)}</span>`
          : `<span class="crm-hook__ok">${icon('check-circle-2', 'w-4 h-4')}Последняя отправка ${E(when(hook.lastAt))}: доставлено</span>`)
        : '';
      return `<div class="crm-leads">
        ${field('Адрес, куда отправлять события', `<div class="crm-leads__url"><input class="crm-in" data-hook-url value="${E(hook.url || '')}" maxlength="500" placeholder="https://hook.eu1.make.com/…" ${dis}><button type="button" class="crm-btn" data-hook-save ${dis}>${hook.enabled ? 'Сохранить' : 'Включить'}</button></div>`, 'Make, Zapier, n8n или ваш сервер. Сообщаем о новом клиенте, смене этапа, успехе и отказе.')}
        ${hook.enabled ? `
        <div class="crm-leads__meta"><span>Отправлено событий: ${Number(hook.sent) || 0}</span><button type="button" class="crm-link" data-hook-test ${dis}>${icon('send', 'w-4 h-4')}Отправить пробное</button></div>
        ${st ? `<div class="crm-leads__meta">${st}</div>` : ''}
        <details class="crm-leads__code">
          <summary>${icon('key-round', 'w-4 h-4')}Подпись для проверки на вашем сервере</summary>
          <p class="crm-leads__hint">Каждый запрос приходит с заголовком <code>X-Blocko-Signature</code>: <code>sha256=</code> и HMAC-SHA256 от строки «<code>X-Blocko-Timestamp</code>.тело запроса» с этим секретом. Make и Zapier могут его не проверять.</p>
          <div class="crm-leads__url"><input class="crm-in" data-hook-secret value="${E(hook.secret || '')}" readonly><button type="button" class="crm-btn" data-hook-copy>${icon('copy', 'w-4 h-4')}Копировать</button></div>
          <div class="crm-leads__meta"><span></span><button type="button" class="crm-link" data-hook-rotate ${dis}>${icon('refresh-cw', 'w-4 h-4')}Сменить секрет</button></div>
        </details>
        <div class="crm-leads__meta"><span></span><button type="button" class="crm-link is-danger" data-hook-off ${dis}>${icon('power', 'w-4 h-4')}Выключить вебхук</button></div>` : ''}
      </div>`;
    };
    const scriptCode = (url) => `<script src="https://blocko.cloud/blocko-lead.js" data-url="${url}" defer></script>`;
    // Правила новой заявки: этап, ответственный (один или по очереди), источник
    const rulesHtml = () => {
      const r = leads.rules || {};
      const saved = s.crm || crm;
      const access = saved.access || {};
      const team = Object.keys(access).filter((u) => ['admin', 'edit', 'own'].includes(access[u]));
      const owner = r.round ? '__round' : (r.ownerId || '');
      const dis = leads.busy ? 'disabled' : '';
      return `<div class="crm-leads__rules">
        ${field('Этап для новой заявки', `<select class="crm-in" data-lead-rule="stage" ${dis}><option value="">Первый этап</option>${openStages(saved).map((st) => `<option value="${E(st.id)}" ${st.id === r.stage ? 'selected' : ''}>${E(st.name)}</option>`).join('')}</select>`)}
        ${field('Ответственный', `<select class="crm-in" data-lead-rule="owner" ${dis}><option value="">Создатель CRM</option>${team.length > 1 ? `<option value="__round" ${owner === '__round' ? 'selected' : ''}>По очереди между менеджерами</option>` : ''}${team.map((u) => `<option value="${E(u)}" ${owner === u ? 'selected' : ''}>${E(s.user(u).name)}</option>`).join('')}</select>`)}
        ${field('Источник, если форма его не передала', `<select class="crm-in" data-lead-rule="source" ${dis}><option value="">Сайт</option>${SOURCES.filter((x) => x !== 'Сайт').map((x) => `<option ${x === r.source ? 'selected' : ''}>${E(x)}</option>`).join('')}</select>`)}
      </div>
      ${field('Принимать заявки только с этих сайтов', `<input class="crm-in" data-lead-sites value="${E((r.sites || []).join(', '))}" maxlength="600" placeholder="Любые сайты. Например: shop.com, promo.shop.com" ${dis}>`, 'Защищает от чужих форм с вашим адресом. Tilda, Make и Zapier работают и без этого списка.')}
      <label class="crm-toggle"><span><b>Сообщать ответственному о заявке</b><small>Пуш, письмо или Telegram, как у напоминаний о сроках. Повторная заявка того же человека тоже приходит.</small></span><input type="checkbox" class="crm-switch" name="leadsNotify" ${r.notify === false ? '' : 'checked'} ${dis}></label>`;
    };
    const stageRow = (st, i) => `<div class="crm-srow" data-i="${i}" style="--c:${COLORS[st.color] || COLORS.slate}">
      <button type="button" class="crm-sdot" data-color title="Цвет"></button>
      <input class="crm-in" data-name value="${E(st.name)}" maxlength="40">
      <select class="crm-in crm-skind" data-kind><option value="" ${!st.kind ? 'selected' : ''}>В работе</option><option value="won" ${st.kind === 'won' ? 'selected' : ''}>Успех</option><option value="lost" ${st.kind === 'lost' ? 'selected' : ''}>Отказ</option></select>
      <button type="button" class="crm-ibtn" data-up ${i ? '' : 'disabled'} aria-label="Выше">${icon('chevron-up', 'w-4 h-4')}</button>
      <button type="button" class="crm-ibtn" data-down aria-label="Ниже">${icon('chevron-down', 'w-4 h-4')}</button>
      <button type="button" class="crm-ibtn" data-rm aria-label="Удалить этап">${icon('trash-2', 'w-4 h-4')}</button>
    </div>`;
    const body = () => `
      <div class="crm-set">
        ${field('Название', `<input class="crm-in" name="crmName" value="${E(crm.name)}" maxlength="80" ${isAdmin ? '' : 'disabled'}>`)}
        <div class="crm-grid2">
          ${field('Валюта', `<select class="crm-in" name="currency" ${isAdmin ? '' : 'disabled'}>${Object.keys(CUR).map((k) => `<option value="${k}" ${crm.currency === k ? 'selected' : ''}>${k} · ${CUR[k]}</option>`).join('')}</select>`)}
          ${field('«Застыл», если нет движения', `<select class="crm-in" name="rotDays" ${isAdmin ? '' : 'disabled'}>${[3, 7, 14, 30].map((d) => `<option value="${d}" ${Number(crm.rotDays || 14) === d ? 'selected' : ''}>${d} ${plural(d, 'день', 'дня', 'дней')}</option>`).join('')}</select>`)}
        </div>
        <div class="crm-set__h"><b>Этапы воронки</b><span class="crm-muted">Это же колонки на доске</span></div>
        <div data-stages>${crm.stages.map(stageRow).join('')}</div>
        ${isAdmin ? `<button type="button" class="crm-link" data-add-stage ${crm.stages.length >= 12 ? 'disabled' : ''}>${icon('plus', 'w-4 h-4')}Добавить этап</button>` : ''}

        <div class="crm-set__h"><b>Вкладка на доске</b></div>
        <label class="crm-toggle"><span><b>Показывать CRM вкладкой в проекте</b><small>Клиенты видны прямо на доске. Только тем, у кого есть доступ к CRM.</small></span><input type="checkbox" class="crm-switch" name="boardTab" ${(crm.__tab == null ? crm.spaceId : crm.__tab) ? 'checked' : ''} ${isAdmin ? '' : 'disabled'}></label>

        ${isAdmin ? `<div class="crm-set__h"><b>Заявки с сайта</b><span class="crm-muted">Сохраняется сразу</span></div><div data-leads>${leadsHtml()}</div>` : ''}
        ${isAdmin ? `<div class="crm-set__h"><b>События в другие сервисы</b><span class="crm-muted">Вебхук</span></div><div data-hook>${hookHtml()}</div>` : ''}

        <div class="crm-set__h"><b>Доступ</b><span class="crm-muted">Участники проекта</span></div>
        <div class="crm-access">${memberIds.map((u) => {
          const user = (board.users || {})[u] || { name: 'Участник' };
          const isOwner = u === board.owner;
          const r = crm.access[u] || '';
          return `<div class="crm-arow">${avatar(user, 30)}<span class="min-w-0 flex-1"><b>${E(user.name || 'Участник')}${u === s.uid ? ' · вы' : ''}</b><small>${isOwner ? 'Владелец проекта' : r ? E(ROLES[r][1]) : 'Нет доступа к CRM'}</small></span>
            <select class="crm-in crm-role" data-uid="${E(u)}" ${!isAdmin || isOwner ? 'disabled' : ''}><option value="">Нет доступа</option>${Object.entries(ROLES).map(([k, v]) => `<option value="${k}" ${r === k ? 'selected' : ''}>${v[0]}</option>`).join('')}</select></div>`;
        }).join('')}</div>
        ${isAdmin ? `<div class="crm-danger"><button type="button" class="crm-link is-danger" data-del-crm>${icon('trash-2', 'w-4 h-4')}Удалить CRM со всеми клиентами</button></div>` : ''}
      </div>`;
    const el = sheet({
      title: 'Настройки CRM', wide: true, body: body(),
      foot: isAdmin ? '<button type="button" class="crm-btn" data-x>Отмена</button><button type="button" class="crm-btn is-primary" data-save>Сохранить</button>' : '<button type="button" class="crm-btn" data-x>Закрыть</button>',
      onMount: (root, close) => {
        const rerender = () => { root.querySelector('.crm-sheet__body').innerHTML = body(); icons(root); };
        const drawLeads = () => { const box = root.querySelector('[data-leads]'); if (box) { box.innerHTML = leadsHtml(); icons(box); } };
        const leadsCall = async (name, data) => {
          leads.busy = true; drawLeads();
          try {
            leads = await api.call(name, { boardId: s.boardId, crmId: s.crmId, ...data });
            return true;
          } catch (er) {
            console.error(er);
            leads.busy = false;
            toast('Не получилось', (api && api.errorMessage(er)) || 'Проверьте интернет и попробуйте ещё раз.', 'alert-circle', 'text-red-500', 'bg-red-50');
            return false;
          } finally { drawLeads(); }
        };
        const drawHook = () => { const box = root.querySelector('[data-hook]'); if (box) { box.innerHTML = hookHtml(); icons(box); } };
        const hookCall = async (name, data) => {
          hook.busy = true; drawHook();
          try {
            const r = await api.call(name, { boardId: s.boardId, crmId: s.crmId, ...data });
            hook.busy = false;
            return r;
          } catch (er) {
            console.error(er);
            hook.busy = false;
            toast('Не получилось', (api && api.errorMessage(er)) || 'Проверьте интернет и попробуйте ещё раз.', 'alert-circle', 'text-red-500', 'bg-red-50');
            return null;
          } finally { drawHook(); }
        };
        const hookSet = (r) => { if (r) { hook = r; if (s.crm) s.crm.modules = { ...(s.crm.modules || {}), hooks: !!r.enabled }; } return r; };
        if (isAdmin && api) {
          api.call('crmHookGet', { boardId: s.boardId, crmId: s.crmId })
            .then((r) => { hook = r; })
            .catch((er) => { console.error(er); hook = { error: api.isBackendUnavailable(er) ? api.BACKEND_DOWN_MESSAGE : 'Не удалось загрузить вебхук. Обновите страницу.' }; })
            .then(drawHook);
        }
        if (isAdmin && api) {
          api.call('crmLeadsGet', { boardId: s.boardId, crmId: s.crmId })
            .then((r) => { leads = r; })
            .catch((er) => { console.error(er); leads = { error: api.isBackendUnavailable(er) ? api.BACKEND_DOWN_MESSAGE : 'Не удалось загрузить настройки заявок. Обновите страницу.' }; })
            .then(drawLeads);
        }
        root.addEventListener('change', async (e) => {
          if (isAdmin && e.target.matches('[data-lead-sites]')) {
            const sites = e.target.value;
            if (sites.trim() === ((leads.rules && leads.rules.sites) || []).join(', ')) return;
            if (await leadsCall('crmLeadsSave', { rules: { sites } })) toast('Список сайтов сохранён', (leads.rules && leads.rules.sites && leads.rules.sites.length) ? 'Заявки из браузера принимаются только с этих сайтов.' : 'Заявки принимаются с любых сайтов.', 'shield-check', 'text-emerald-500', 'bg-emerald-50');
            return;
          }
          if (isAdmin && e.target.matches('[name=leadsNotify]')) {
            const notify = e.target.checked;
            if (await leadsCall('crmLeadsSave', { rules: { notify } })) toast(notify ? 'Сообщения о заявках включены' : 'Сообщения о заявках выключены', notify ? 'Ответственный узнает о заявке сразу. Включить пуш или Telegram: профиль → «Напоминания о сроках».' : 'Заявки по-прежнему приходят в CRM.', notify ? 'bell' : 'bell-off', 'text-emerald-500', 'bg-emerald-50');
            return;
          }
          if (isAdmin && e.target.matches('[data-lead-rule]')) {
            const box = root.querySelector('.crm-leads__rules');
            const val = (k) => box.querySelector(`[data-lead-rule="${k}"]`).value;
            const owner = val('owner');
            const rules = { stage: val('stage'), ownerId: owner === '__round' ? '' : owner, round: owner === '__round', source: val('source') };
            if (await leadsCall('crmLeadsSave', { rules })) toast('Правила заявок сохранены', 'Новые заявки пойдут по этим правилам.', 'check', 'text-emerald-500', 'bg-emerald-50');
            return;
          }
          if (!isAdmin || !e.target.matches('[name=leadsOn]')) return;
          const on = e.target.checked;
          if (await leadsCall('crmLeadsSave', { enabled: on })) toast(on ? 'Приём заявок включён' : 'Приём заявок выключен', on ? 'Скопируйте адрес и вставьте его в форму или сервис.' : 'Заявки по старому адресу больше не принимаются.', on ? 'inbox' : 'pause', 'text-emerald-500', 'bg-emerald-50');
        });
        const readStages = () => { root.querySelectorAll('[data-stages] .crm-srow').forEach((row) => { const i = Number(row.dataset.i); crm.stages[i].name = row.querySelector('[data-name]').value.trim().slice(0, 40) || crm.stages[i].name; crm.stages[i].kind = row.querySelector('[data-kind]').value || undefined; if (!crm.stages[i].kind) delete crm.stages[i].kind; }); crm.name = root.querySelector('[name=crmName]').value.trim().slice(0, 80) || crm.name; crm.currency = root.querySelector('[name=currency]').value; crm.rotDays = Number(root.querySelector('[name=rotDays]').value); crm.__tab = root.querySelector('[name=boardTab]').checked; };
        root.addEventListener('click', async (e) => {
          if (!isAdmin) return;
          if (e.target.closest('[data-hook-save]')) {
            const url = root.querySelector('[data-hook-url]').value.trim();
            if (!url) return toast('Вставьте адрес', 'Например, адрес сценария в Make или Zapier.', 'alert-circle', 'text-amber-500', 'bg-amber-50');
            const was = hook.enabled;
            if (hookSet(await hookCall('crmHookSave', { url }))) toast(was ? 'Адрес сохранён' : 'Вебхук включён', 'Нажмите «Отправить пробное», чтобы проверить связь.', 'webhook', 'text-emerald-500', 'bg-emerald-50');
            return;
          }
          if (e.target.closest('[data-hook-test]')) {
            const r = await hookCall('crmHookTest', {});
            if (r) {
              const g = await api.call('crmHookGet', { boardId: s.boardId, crmId: s.crmId }).catch(() => null);
              if (g) { hook = g; drawHook(); }
              if (r.ok) toast('Пробное событие доставлено', `Сервис ответил ${r.status}.`, 'check', 'text-emerald-500', 'bg-emerald-50');
              else toast('Сервис не принял событие', r.error || `Ответ ${r.status}. Проверьте адрес и что сценарий включён.`, 'alert-circle', 'text-red-500', 'bg-red-50');
            }
            return;
          }
          if (e.target.closest('[data-hook-copy]')) {
            const inp = root.querySelector('[data-hook-secret]');
            try { await navigator.clipboard.writeText(inp.value); toast('Секрет скопирован', 'Храните его только на своём сервере.', 'copy', 'text-emerald-500', 'bg-emerald-50'); } catch (er) { inp.select(); }
            return;
          }
          if (e.target.closest('[data-hook-rotate]')) {
            confirmBox('Сменить секрет?', 'Старая подпись перестанет проходить проверку. Новый секрет нужно будет вставить на ваш сервер.', 'Сменить секрет', async () => {
              if (hookSet(await hookCall('crmHookSave', { rotate: true }))) toast('Секрет сменён', 'Вставьте новый секрет на ваш сервер.', 'refresh-cw', 'text-emerald-500', 'bg-emerald-50');
            });
            return;
          }
          if (e.target.closest('[data-hook-off]')) {
            confirmBox('Выключить вебхук?', 'События CRM перестанут уходить на этот адрес.', 'Выключить', async () => {
              if (hookSet(await hookCall('crmHookSave', { url: '' }))) toast('Вебхук выключен', 'События больше не отправляются.', 'power', 'text-emerald-500', 'bg-emerald-50');
            });
            return;
          }
          const copyBtn = e.target.closest('[data-leads-copy], [data-leads-copy-form], [data-leads-copy-script]');
          if (copyBtn) {
            const what = copyBtn.hasAttribute('data-leads-copy-form') ? 'form' : copyBtn.hasAttribute('data-leads-copy-script') ? 'script' : 'url';
            const inp = root.querySelector({ form: '[data-leads-form]', script: '[data-leads-script]', url: '[data-leads-url]' }[what]);
            const done = () => ({
              form: () => toast('Код формы скопирован', 'Вставьте его в HTML-блок на странице сайта.', 'copy', 'text-emerald-500', 'bg-emerald-50'),
              script: () => toast('Строка скопирована', 'Вставьте её на сайт перед </body>.', 'copy', 'text-emerald-500', 'bg-emerald-50'),
              url: () => toast('Адрес скопирован', 'Вставьте его в форму сайта или в Make, Zapier.', 'copy', 'text-emerald-500', 'bg-emerald-50'),
            })[what]();
            try { await navigator.clipboard.writeText(inp.value); done(); } catch (er) { inp.select(); try { document.execCommand('copy'); done(); } catch (x) { /* выделено — скопируют сами */ } }
            return;
          }
          if (e.target.closest('[data-leads-rotate]')) {
            confirmBox('Сменить адрес заявок?', 'Старый адрес сразу перестанет работать. Новый нужно будет вставить во все формы и сервисы.', 'Сменить адрес', async () => {
              if (await leadsCall('crmLeadsSave', { rotate: true })) toast('Адрес заявок сменён', 'Вставьте новый адрес в формы и сервисы.', 'refresh-cw', 'text-emerald-500', 'bg-emerald-50');
            });
            return;
          }
          const row = e.target.closest('.crm-srow');
          const i = row ? Number(row.dataset.i) : -1;
          if (e.target.closest('[data-color]')) { readStages(); const keys = Object.keys(COLORS); crm.stages[i].color = keys[(keys.indexOf(crm.stages[i].color) + 1) % keys.length]; rerender(); return; }
          if (e.target.closest('[data-up]') && i > 0) { readStages(); [crm.stages[i - 1], crm.stages[i]] = [crm.stages[i], crm.stages[i - 1]]; rerender(); return; }
          if (e.target.closest('[data-down]') && i < crm.stages.length - 1) { readStages(); [crm.stages[i + 1], crm.stages[i]] = [crm.stages[i], crm.stages[i + 1]]; rerender(); return; }
          if (e.target.closest('[data-rm]')) {
            readStages();
            if (crm.stages.length <= 2) return toast('Нужно минимум 2 этапа', 'Воронке нужен хотя бы один рабочий этап и итог.', 'alert-circle', 'text-amber-500', 'bg-amber-50');
            const n = s.clients.filter((c) => c.stage === crm.stages[i].id).length;
            if (n) return toast('На этапе есть клиенты', `Перенесите ${n} ${plural(n, 'клиента', 'клиентов', 'клиентов')} на другой этап, затем удалите его.`, 'alert-circle', 'text-amber-500', 'bg-amber-50');
            crm.stages.splice(i, 1); rerender(); return;
          }
          if (e.target.closest('[data-add-stage]')) {
            readStages();
            const at = crm.stages.findIndex((x) => x.kind);
            crm.stages.splice(at < 0 ? crm.stages.length : at, 0, { id: rid('st_'), name: 'Новый этап', color: 'blue' });
            rerender();
            setTimeout(() => { const ins = root.querySelectorAll('[data-stages] [data-name]'); const inp = ins[at < 0 ? ins.length - 1 : at]; if (inp) { inp.focus(); inp.select(); } }, 30);
            return;
          }
          if (e.target.closest('[data-del-crm]')) {
            confirmBox('Удалить CRM?', `«${crm.name}», все клиенты и их история будут удалены без возврата.`, 'Удалить навсегда', async () => {
              close();
              try { await deleteCrm(s); toast('CRM удалена', crm.name, 'trash-2', 'text-red-500', 'bg-red-50'); if (hooks.onDeleted) hooks.onDeleted(); } catch (er) { fail(er); }
            });
            return;
          }
          if (e.target.closest('[data-save]')) {
            readStages();
            const kinds = crm.stages.map((x) => x.kind || '');
            if (!kinds.includes('')) return toast('Нужен рабочий этап', 'Хотя бы один этап должен быть «В работе».', 'alert-circle', 'text-amber-500', 'bg-amber-50');
            const access = {};
            root.querySelectorAll('.crm-role').forEach((sel) => { if (sel.value) access[sel.dataset.uid] = sel.value; });
            access[board.owner] = 'admin';
            Object.keys(crm.access).forEach((u) => { if (!memberIds.includes(u) && u !== board.owner) delete access[u]; });
            if (!access[s.uid] && s.uid !== board.owner) access[s.uid] = crm.access[s.uid];
            const btn = e.target.closest('[data-save]'); btn.disabled = true;
            try {
              const stages = crm.stages.map((x) => (x.kind ? { id: x.id, name: x.name, color: x.color, kind: x.kind } : { id: x.id, name: x.name, color: x.color }));
              let spaceId = crm.spaceId || null;
              try {
                if (crm.__tab && !spaceId) spaceId = await tabs.addTab(crm.name, s.crmId);
                if (!crm.__tab && spaceId) { await tabs.removeTab(spaceId); spaceId = null; }
                if (crm.__tab && spaceId && crm.name !== s.crm.name) await tabs.renameTab(spaceId, crm.name);
              } catch (er) { tabFail(er); spaceId = hasTab(s.board, s.crm) ? s.crm.spaceId : null; }
              await s.saveCrm({ name: crm.name, currency: crm.currency, rotDays: crm.rotDays, stages, access, members: Object.keys(access), spaceId });
              close();
              toast('Сохранено', 'Настройки CRM обновлены.', 'check', 'text-emerald-500', 'bg-emerald-50');
            } catch (er) { btn.disabled = false; fail(er); }
          }
        });
      },
    });
    return el;
  }

  async function deleteCrm(s) {
    const cl = await ref.clients(s.boardId, s.crmId).get();
    for (const d of cl.docs) {
      const ev = await d.ref.collection('events').get().catch(() => null);
      const b = db.batch();
      if (ev) ev.docs.forEach((x) => b.delete(x.ref));
      b.delete(d.ref);
      await b.commit();
    }
    if (hasTab(s.board, s.crm)) await tabHooks(s.boardId).removeTab(s.crm.spaceId).catch(() => {});
    await ref.crm(s.boardId, s.crmId).delete();
  }

  // =====================================================================
  // Создание CRM
  // =====================================================================
  async function createCrm({ boardId, board, uid, name, template, boardTab }) {
    const tpl = TEMPLATES[template] || TEMPLATES.sales;
    const access = { [board.owner]: 'admin', [uid]: 'admin' };
    const id = rid('crm_');
    const spaceId = null;
    await ref.crm(boardId, id).set({
      name: name.slice(0, 80), template, color: 'blue', currency: 'UAH', rotDays: 14,
      stages: tpl.stages.map(([n, c, kind]) => (kind ? { id: rid('st_'), name: n, color: c, kind } : { id: rid('st_'), name: n, color: c })),
      access, members: Object.keys(access), spaceId, createdBy: uid, createdAt: Date.now(), updatedAt: Date.now(),
    });
    if (!boardTab) return { id, spaceId: null };
    try {
      const sid = await tabHooks(boardId).addTab(name, id);
      await ref.crm(boardId, id).update({ spaceId: sid, updatedAt: Date.now() });
      return { id, spaceId: sid };
    } catch (e) { tabFail(e); return { id, spaceId: null }; }
  }

  // Мастер «Новая CRM»: проект → название → шаблон этапов → вкладка на доске
  function openCreate({ boards, boardId, uid, onCreated }) {
    const list = boards.filter((b) => b.canEdit);
    if (!list.length) { toast('Нет подходящих проектов', 'CRM создают владелец или редактор облачного проекта.', 'info'); return; }
    let tpl = 'sales';
    const tplHtml = () => Object.entries(TEMPLATES).map(([k, t]) => `<button type="button" class="crm-tpl ${k === tpl ? 'on' : ''}" data-tpl="${k}"><span class="crm-tpl__ic">${icon(t.icon, 'w-[18px] h-[18px]')}</span><span class="min-w-0"><b>${E(t.label)}</b><small>${E(t.hint)}</small><em>${t.stages.map((x) => E(x[0])).join(' → ')}</em></span></button>`).join('');
    sheet({
      title: 'Новая CRM', wide: true,
      body: `<form data-f>
        ${list.length > 1 || !boardId ? field('Проект', `<select class="crm-in" name="board">${list.map((b) => `<option value="${E(b.id)}" ${b.id === boardId ? 'selected' : ''}>${E(b.title)}</option>`).join('')}</select>`, 'Клиенты будут видны только тем, кому вы дадите доступ к CRM.') : `<input type="hidden" name="board" value="${E(list[0].id)}">`}
        ${field('Название', '<input class="crm-in" name="name" maxlength="80" placeholder="Продажи, Заказы, Запись…" required autocomplete="off">')}
        <div class="crm-field"><span>Что ведём</span><div class="crm-tpls" data-tpls>${tplHtml()}</div><small>Этапы можно переименовать, добавить или убрать потом в настройках.</small></div>
        <label class="crm-toggle"><span><b>Вкладка на доске проекта</b><small>Воронка появится отдельной вкладкой: колонки — этапы, карточки — клиенты.</small></span><input type="checkbox" class="crm-switch" name="tab" checked></label>
      </form>`,
      foot: '<button type="button" class="crm-btn" data-x>Отмена</button><button type="button" class="crm-btn is-primary" data-ok>Создать CRM</button>',
      onMount: (el, close) => {
        const f = el.querySelector('[data-f]');
        setTimeout(() => f.name.focus(), 60);
        el.querySelector('[data-tpls]').addEventListener('click', (e) => {
          const b = e.target.closest('[data-tpl]'); if (!b) return;
          tpl = b.dataset.tpl;
          el.querySelectorAll('[data-tpl]').forEach((x) => x.classList.toggle('on', x === b));
          if (!f.name.value.trim() || Object.values(TEMPLATES).some((t) => t.label === f.name.value)) f.name.value = TEMPLATES[tpl].label;
        });
        const go = async () => {
          const name = f.name.value.trim();
          if (!name) { f.name.focus(); return; }
          const b = list.find((x) => x.id === f.board.value) || list[0];
          const btn = el.querySelector('[data-ok]'); btn.disabled = true;
          try {
            const r = await createCrm({ boardId: b.id, board: b.data, uid, name, template: tpl, boardTab: f.tab.checked });
            close();
            toast('CRM создана', `«${name}» готова. Добавьте первого клиента.`, 'contact', 'text-emerald-500', 'bg-emerald-50');
            if (onCreated) onCreated({ boardId: b.id, crmId: r.id, spaceId: r.spaceId });
          } catch (e) { btn.disabled = false; fail(e); }
        };
        el.querySelector('[data-ok]').addEventListener('click', go);
        f.addEventListener('submit', (e) => { e.preventDefault(); go(); });
      },
    });
  }

  /** Все CRM проекта, доступные мне */
  async function listCrms(boardId, uid) {
    const snap = await ref.crms(boardId).where('members', 'array-contains', uid).get();
    return snap.docs.map((d) => ({ id: d.id, ...d.data() }));
  }

  // =====================================================================
  // Тулбар и представления (окно CRM и вкладка доски)
  // =====================================================================
  function toolbarHtml(s, opts = {}) {
    const crm = s.crm;
    const r = s.role();
    const st = stats(s);
    const owners = [...new Set(s.clients.map((c) => c.ownerId).filter(Boolean))];
    return `<div class="crm-bar-top">
      ${opts.title ? `<div class="crm-title"><span class="crm-title__ic">${icon('contact', 'w-4 h-4')}</span><div class="min-w-0"><b>${E(crm.name)}</b><small>${st.open.length} в работе · ${short(st.openSum, crm.currency)}${st.overdue.length ? ` · <span class="text-rose-500">${st.overdue.length} просрочено</span>` : ''}</small></div></div>` : ''}
      ${opts.views ? `<div class="crm-seg crm-views" role="tablist">${[['pipeline', 'kanban', 'Воронка'], ['list', 'list', 'Список'], ['stats', 'pie-chart', 'Сводка']].map(([k, ic, l]) => `<button type="button" role="tab" data-view="${k}" class="${(s.view || 'pipeline') === k ? 'on' : ''}">${icon(ic, 'w-4 h-4')}<span>${l}</span></button>`).join('')}</div>` : ''}
      <span class="flex-1"></span>
      <label class="crm-search">${icon('search', 'w-4 h-4')}<input data-crm-q value="${E(s.q)}" placeholder="Поиск клиента"></label>
      ${owners.length > 1 && r !== 'own' ? `<select class="crm-in crm-ownerf" data-crm-owner><option value="">Все ответственные</option>${owners.map((u) => `<option value="${E(u)}" ${s.owner === u ? 'selected' : ''}>${E(s.user(u).name)}</option>`).join('')}</select>` : ''}
      ${opts.open ? `<button type="button" class="crm-btn" data-crm-open title="Открыть в окне CRM">${icon('maximize-2', 'w-4 h-4')}<span class="hidden md:inline">Окно CRM</span></button>` : ''}
      <button type="button" class="crm-ibtn crm-ibtn--b" data-crm-settings title="Настройки CRM" aria-label="Настройки CRM">${icon('settings-2', 'w-[18px] h-[18px]')}</button>
      ${can.write(r) ? `<button type="button" class="crm-btn is-primary" data-crm-add="">${icon('user-plus', 'w-4 h-4')}<span>Клиент</span></button>` : ''}
    </div>`;
  }

  /** Подключить CRM к контейнеру: рендер + события. Возвращает { refresh, destroy } */
  function mount(s, root, opts = {}) {
    let sortables = [];
    let lastHtml = '';
    const draw = () => {
      if (s.dragging) return;
      if (!s.crm) {
        root.innerHTML = s.error === 'denied' || s.error === 'gone'
          ? `<div class="crm-empty-big">${icon('lock', 'w-8 h-8')}<b>${s.error === 'gone' ? 'CRM удалена' : 'Нет доступа к CRM'}</b><span>${s.error === 'gone' ? 'Её удалил администратор.' : 'Попросите администратора CRM выдать вам доступ.'}</span></div>`
          : '<div class="crm-loading"><i></i><i></i><i></i></div>';
        icons(root); return;
      }
      const view = opts.compact ? 'pipeline' : (s.view || 'pipeline');
      const q = root.querySelector('[data-crm-q]');
      const hadFocus = q && document.activeElement === q;
      const pos = hadFocus ? q.selectionStart : 0;
      const scrollers = [...root.querySelectorAll('.crm-col__list')].map((x) => x.scrollTop);
      const pipeScroll = root.querySelector('.crm-pipe') ? root.querySelector('.crm-pipe').scrollLeft : 0;
      const html = `${toolbarHtml(s, { title: opts.compact, views: !opts.compact, open: opts.compact && opts.onOpen })}
        <div class="crm-view">${view === 'list' ? listHtml(s) : view === 'stats' ? statsHtml(s) : (s.visible().length || s.q || s.owner || !s.ready ? pipelineHtml(s, opts) : `${emptyClients(s)}${pipelineHtml(s, opts)}`)}</div>`;
      if (html === lastHtml) return;
      lastHtml = html;
      sortables.forEach((x) => x.destroy());
      root.innerHTML = html;
      icons(root);
      root.querySelectorAll('.crm-col__list').forEach((x, i) => { x.scrollTop = scrollers[i] || 0; });
      const pipe = root.querySelector('.crm-pipe'); if (pipe) pipe.scrollLeft = pipeScroll;
      if (hadFocus) { const n = root.querySelector('[data-crm-q]'); n.focus(); n.setSelectionRange(pos, pos); }
      sortables = view === 'pipeline' ? bindPipeline(s, root) : [];
    };
    const off = s.on(draw);
    const onClick = (e) => {
      const add = e.target.closest('[data-crm-add]');
      if (add) { quickAdd(s, add.dataset.crmAdd || null); return; }
      const card = e.target.closest('[data-crm-client]');
      if (card && !e.target.closest('a,button:not([data-crm-client])')) { openClient(s, card.dataset.crmClient); return; }
      if (e.target.closest('[data-crm-settings]')) { openSettings(s, opts.hooks || {}); return; }
      if (e.target.closest('[data-crm-open]') && opts.onOpen) { opts.onOpen(); return; }
      const v = e.target.closest('[data-view]');
      if (v) { s.view = v.dataset.view; lastHtml = ''; draw(); if (opts.onView) opts.onView(s.view); return; }
      const so = e.target.closest('[data-sort]');
      if (so) { if (s.sort === so.dataset.sort) s.sortDir = -(s.sortDir || -1); else { s.sort = so.dataset.sort; s.sortDir = -1; } lastHtml = ''; draw(); }
    };
    const onKey = (e) => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-crm-client]')) { e.preventDefault(); openClient(s, e.target.dataset.crmClient); } };
    const onInput = (e) => { if (e.target.matches('[data-crm-q]')) { s.q = e.target.value; draw(); } };
    const onChange = (e) => { if (e.target.matches('[data-crm-owner]')) { s.owner = e.target.value; draw(); } };
    root.addEventListener('click', onClick);
    root.addEventListener('keydown', onKey);
    root.addEventListener('input', onInput);
    root.addEventListener('change', onChange);
    draw();
    return {
      refresh: () => { lastHtml = ''; draw(); },
      destroy: () => { off(); sortables.forEach((x) => x.destroy()); root.removeEventListener('click', onClick); root.removeEventListener('keydown', onKey); root.removeEventListener('input', onInput); root.removeEventListener('change', onChange); },
    };
  }

  window.BlockoCRM = { TEMPLATES, ROLES, COLORS, SOURCES, CUR, session, mount, openClient, quickAdd, openSettings, openCreate, createCrm, listCrms, tabHooks, hasTab, roleOf, can, stats, avatar, sheet, field, ref, rid, money, short };
})();
