// =====================================================================
// Blocko — «Рассылки» (mailings.html). Канал «Почта» работает через Brevo клиента:
//   обзор, рассылки (черновики + отправленные со статистикой), контакты и списки с импортом,
//   одно письмо, отправители, настройки. Редактор писем из блоков с предпросмотром ПК/телефон.
// Ключ Brevo хранится на сервере зашифрованным; все обращения к Brevo — через Worker (BlockoAPI).
// Черновики писем — Firestore mail_drafts/{uid}/items (видит только владелец).
// Каналы «Telegram», «Viber», «SMS», «WhatsApp» — в разработке.
// =====================================================================
(function () {
  'use strict';

  const H = window.BlockoMailHtml;
  const esc = H.esc;
  const $ = (s, r) => (r || document).querySelector(s);
  const $$ = (s, r) => [...(r || document).querySelectorAll(s)];
  const icons = (root) => { if (window.lucide) lucide.createIcons(root ? { root } : undefined); };
  const fmt = (n) => Number(n || 0).toLocaleString('ru-RU');
  const pct = (a, b) => (b ? `${Math.round((a / b) * 1000) / 10}%` : '—');
  const plural = (n, a, b, c) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? b : c; };
  const api = (name, data) => BlockoAPI.call(name, data || {});
  const errText = (e, d) => (BlockoAPI.errorMessage && BlockoAPI.errorMessage(e)) || (e && e.message) || d;
  const uidShort = () => Math.random().toString(36).slice(2, 10);

  const CHANNELS = [
    { id: 'email', label: 'Почта', icon: 'mail' },
    { id: 'telegram', label: 'Telegram', icon: 'send', soon: 'Рассылки подписчикам вашего Telegram-бота: новости, акции, напоминания о записи. Подключение бота по токену из @BotFather.' },
    { id: 'viber', label: 'Viber', icon: 'message-circle', soon: 'Сообщения подписчикам вашего Viber-бота — популярно у клиентов в Украине.' },
    { id: 'sms', label: 'SMS', icon: 'smartphone', soon: 'SMS через тот же Brevo: напоминания, коды, короткие акции. Оплата — кредитами Brevo по тарифу страны.' },
    { id: 'whatsapp', label: 'WhatsApp', icon: 'messages-square', soon: 'Рассылки в WhatsApp через Brevo по одобренным шаблонам WhatsApp Business.' },
  ];
  const NAV = [
    ['overview', 'Обзор', 'layout-dashboard'],
    ['campaigns', 'Рассылки', 'send'],
    ['contacts', 'Контакты', 'users'],
    ['single', 'Одно письмо', 'mail-plus'],
    ['senders', 'Отправители', 'at-sign'],
    ['settings', 'Подключение', 'plug'],
  ];
  const STATUS = {
    sent: ['Отправлена', 'bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'],
    queued: ['Запланирована', 'bg-blue-500/10 text-blue-600 dark:text-blue-400'],
    scheduled: ['Запланирована', 'bg-blue-500/10 text-blue-600 dark:text-blue-400'],
    inProcess: ['Отправляется', 'bg-amber-500/10 text-amber-600 dark:text-amber-400'],
    draft: ['Черновик в Brevo', 'bg-gray-500/10 text-gray-500'],
    suspended: ['Остановлена', 'bg-rose-500/10 text-rose-600 dark:text-rose-400'],
    archive: ['В архиве', 'bg-gray-500/10 text-gray-500'],
  };

  const S = {
    user: null, channel: 'email', view: 'overview', status: null,
    lists: [], senders: [], campaigns: [], drafts: [],
    contacts: { listId: null, items: [], count: 0, q: '', sel: new Set(), loading: false },
    editor: null, allContacts: null,
  };

  // ---------- общие элементы ----------
  function toast(text) {
    const t = $('#mlToast');
    t.textContent = text;
    t.classList.remove('opacity-0', 'translate-y-2');
    clearTimeout(toast.t);
    toast.t = setTimeout(() => t.classList.add('opacity-0', 'translate-y-2'), 3200);
  }

  /** Окно: { title, body (HTML), actions: [{ label, kind, value }] } → Promise(value | null) */
  function modal({ title, body, actions, wide, onMount }) {
    return new Promise((resolve) => {
      const el = document.createElement('div');
      el.className = 'fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-gray-950/60 backdrop-blur-sm p-0 sm:p-4';
      el.innerHTML = `<div class="ml-card ml-in w-full ${wide ? 'sm:max-w-2xl' : 'sm:max-w-md'} max-h-[92dvh] flex flex-col rounded-b-none sm:rounded-[22px] shadow-2xl" role="dialog" aria-modal="true" aria-label="${esc(title)}">
        <div class="px-5 pt-5 pb-3 flex items-start gap-3"><h2 class="text-lg font-semibold tracking-tight flex-1">${esc(title)}</h2><button type="button" class="bl-icon-btn -mr-2 -mt-1" data-v="" aria-label="Закрыть"><i data-lucide="x" class="w-5 h-5"></i></button></div>
        <div class="px-5 pb-4 overflow-y-auto thin-scroll" data-body>${body}</div>
        <div class="px-5 py-4 border-t border-gray-100 dark:border-gray-800 flex flex-wrap justify-end gap-2">${(actions || []).map((a) => `<button type="button" class="ml-btn ${a.kind || 'ghost'}" data-v="${esc(a.value)}">${a.label}</button>`).join('')}</div>
      </div>`;
      document.body.appendChild(el);
      icons(el);
      const done = (v) => { el.remove(); document.removeEventListener('keydown', onKey); resolve(v); };
      const onKey = (e) => { if (e.key === 'Escape') done(null); };
      document.addEventListener('keydown', onKey);
      el.addEventListener('click', (e) => {
        if (e.target === el) return done(null);
        const b = e.target.closest('[data-v]');
        if (!b) return;
        const v = b.dataset.v;
        if (!v) return done(null);
        if (el.validate && !el.validate(v)) return;
        done(el.collect ? el.collect(v) : v);
      });
      if (onMount) onMount(el);
      const first = el.querySelector('input,textarea,select');
      if (first) setTimeout(() => first.focus(), 30);
    });
  }

  // ---------- каналы ----------
  function renderChannels() {
    const html = CHANNELS.map((c) => {
      const on = c.id === S.channel;
      return `<button type="button" data-channel="${c.id}" class="inline-flex items-center gap-1.5 h-8 px-3 rounded-lg text-xs font-semibold whitespace-nowrap transition-colors ${on ? 'bg-white dark:bg-gray-800 shadow-sm text-gray-900 dark:text-white' : 'text-gray-500 hover:text-gray-900 dark:hover:text-white'}"><i data-lucide="${c.icon}" class="w-3.5 h-3.5"></i>${c.label}${c.soon ? '<span class="ml-0.5 text-[9px] font-bold uppercase tracking-wide px-1.5 py-0.5 rounded bg-gray-200/80 dark:bg-gray-700/80 text-gray-500 dark:text-gray-400">скоро</span>' : ''}</button>`;
    }).join('');
    $('#mlChannels').innerHTML = html;
    $('#mlChannelsMobile').innerHTML = html;
    icons($('#mlChannels')); icons($('#mlChannelsMobile'));
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-channel]');
    if (!b) return;
    S.channel = b.dataset.channel;
    renderChannels();
    render();
  });

  function renderSoon(c) {
    $('#mlApp').innerHTML = `<div class="flex-1 overflow-y-auto p-6"><div class="max-w-lg mx-auto text-center py-16 ml-in">
      <span class="mx-auto w-16 h-16 rounded-2xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center"><i data-lucide="${c.icon}" class="w-8 h-8"></i></span>
      <h2 class="mt-5 text-xl font-semibold">${esc(c.label)} — в разработке</h2>
      <p class="mt-2 text-sm text-gray-500 dark:text-gray-400">${esc(c.soon)}</p>
      <p class="mt-6 text-xs text-gray-400">Списки и шаблоны будут общими с почтовыми рассылками. А пока — <button type="button" data-channel="email" class="text-blue-600 dark:text-blue-400 font-semibold hover:underline">рассылки по почте</button>.</p>
    </div></div>`;
    icons($('#mlApp'));
  }

  // ---------- данные ----------
  const draftsRef = () => db.collection('mail_drafts').doc(S.user.uid).collection('items');

  async function loadAll(force) {
    S.status = await api('mailStatus');
    if (!S.status.connected) return;
    const [lists, senders, campaigns, drafts] = await Promise.all([
      api('mailLists').catch(() => ({ lists: [] })),
      api('mailSenders').catch(() => ({ senders: [] })),
      api('mailCampaigns', { limit: 50 }).catch(() => ({ campaigns: [] })),
      draftsRef().orderBy('updatedAt', 'desc').limit(100).get().then((q) => q.docs.map((d) => ({ id: d.id, ...d.data() }))).catch(() => []),
    ]);
    S.lists = lists.lists || [];
    S.senders = senders.senders || [];
    S.campaigns = campaigns.campaigns || [];
    S.drafts = drafts;
    if (force) S.allContacts = null;
  }

  async function refresh() {
    const b = $('#syncBtn');
    b.classList.add('is-busy');
    try { await loadAll(true); if (S.view === 'contacts' && S.contacts.listId) await loadContacts(true); render(); toast('Обновлено'); }
    catch (e) { toast(errText(e, 'Не удалось обновить')); }
    finally { b.classList.remove('is-busy'); }
  }

  // ---------- каркас почты ----------
  function renderSkeleton() {
    const row = (w) => `<div class="flex items-center gap-3 p-4 rounded-2xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900"><span class="bl-sk w-10 h-10 rounded-xl flex-none"></span><span class="flex-1 min-w-0 space-y-2"><span class="bl-sk h-3.5" style="width:${w}%"></span><span class="bl-sk h-2.5 w-1/3"></span></span><span class="bl-sk h-8 w-20 rounded-lg flex-none"></span></div>`;
    $('#mlApp').innerHTML = `
      <aside class="hidden lg:flex flex-col w-60 flex-shrink-0 border-r border-gray-200/80 dark:border-gray-800 p-3 gap-2" aria-hidden="true">${[70, 55, 62, 48].map((w) => `<span class="bl-sk h-9 rounded-xl" style="width:${w + 25}%"></span>`).join('')}</aside>
      <div class="flex-1 min-w-0 p-4 sm:p-6 space-y-3" aria-busy="true" aria-label="Загружаем рассылки">
        <span class="bl-sk h-6 w-48 mb-4"></span>
        ${[62, 48, 70, 54].map(row).join('')}
      </div>`;
  }

  function render() {
    if (S.channel !== 'email') return renderSoon(CHANNELS.find((c) => c.id === S.channel));
    if (!S.status || !S.status.connected) return renderConnect();
    if (S.editor) return renderEditor();
    $('#mlApp').innerHTML = `
      <aside class="hidden lg:flex flex-col w-60 flex-shrink-0 border-r border-gray-200/80 dark:border-gray-800 p-3 gap-1 ml-nav overflow-y-auto">
        ${NAV.map(([id, l, ic]) => `<button type="button" data-view="${id}" class="${S.view === id ? 'on' : ''}"><i data-lucide="${ic}" class="w-4 h-4"></i>${l}${id === 'campaigns' && S.drafts.length ? `<span class="ml-auto text-[11px] font-semibold text-gray-400">${S.drafts.length}</span>` : ''}</button>`).join('')}
        <div class="mt-auto p-3 rounded-2xl bg-gray-100/70 dark:bg-gray-900 text-xs text-gray-500 dark:text-gray-400">
          <div class="flex items-center gap-2 font-semibold text-gray-700 dark:text-gray-200"><span class="w-2 h-2 rounded-full bg-emerald-500"></span>Brevo подключён</div>
          <div class="mt-1 truncate">${esc((S.status.account && (S.status.account.company || S.status.account.email)) || '')}</div>
          ${creditsLine()}
        </div>
      </aside>
      <div class="flex-1 min-w-0 flex flex-col">
        <nav class="lg:hidden flex gap-1 px-3 py-2 overflow-x-auto hide-scroll border-b border-gray-200/80 dark:border-gray-800 ml-nav">${NAV.map(([id, l, ic]) => `<button type="button" data-view="${id}" class="${S.view === id ? 'on' : ''} !w-auto flex-none"><i data-lucide="${ic}" class="w-4 h-4"></i>${l}</button>`).join('')}</nav>
        <div id="mlView" class="flex-1 min-h-0 overflow-y-auto thin-scroll"></div>
      </div>`;
    icons($('#mlApp'));
    const v = { overview: viewOverview, campaigns: viewCampaigns, contacts: viewContacts, single: viewSingle, senders: viewSenders, settings: viewSettings }[S.view] || viewOverview;
    v($('#mlView'));
    icons($('#mlView'));
  }
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-view]');
    if (!b) return;
    if (b.dataset.view === 'single') { openEditor({ kind: 'single' }); return; }
    S.view = b.dataset.view;
    render();
  });

  function creditsLine() {
    const a = S.status && S.status.account;
    if (!a || a.credits == null) return '';
    const daily = a.creditsType === 'sendLimit';
    return `<div class="mt-2"><span class="text-gray-900 dark:text-white font-semibold">${fmt(a.credits)}</span> ${daily ? 'писем осталось сегодня' : 'писем на балансе'}</div>`;
  }

  // ---------- подключение ----------
  function renderConnect() {
    const broken = S.status && S.status.broken;
    $('#mlApp').innerHTML = `<div class="flex-1 overflow-y-auto thin-scroll"><div class="max-w-3xl mx-auto p-4 sm:p-8 ml-in">
      <div class="ml-card p-6 sm:p-8 relative overflow-hidden">
        <span aria-hidden="true" class="pointer-events-none absolute -top-24 -right-20 w-80 h-80 rounded-full bg-gradient-to-br from-blue-500/20 to-cyan-400/10 blur-3xl"></span>
        <div class="relative flex items-start gap-4">
          <span class="w-12 h-12 rounded-2xl bg-blue-600 text-white flex items-center justify-center flex-none shadow-lg shadow-blue-600/30"><i data-lucide="mail" class="w-6 h-6"></i></span>
          <div><h2 class="text-xl font-semibold tracking-tight">Почтовые рассылки через Brevo</h2>
          <p class="mt-1 text-sm text-gray-500 dark:text-gray-400">Списки клиентов, красивые письма, рассылка всем или одному, статистика открытий и кликов. Brevo бесплатно отправляет <b class="text-gray-900 dark:text-white">300 писем в день</b> и хранит до 100 000 контактов. Контакты и отписки остаются в вашем аккаунте Brevo.</p></div>
        </div>
        ${broken ? `<div class="relative mt-5 p-3 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 text-sm">${esc(S.status.message || 'Ключ перестал работать — подключите заново.')}</div>` : ''}
        <ol class="relative mt-6 grid sm:grid-cols-3 gap-3 text-sm">
          ${[['user-plus', 'Создайте аккаунт', 'Бесплатно на brevo.com — нужна только почта.', 'https://onboarding.brevo.com/account/register'],
             ['key-round', 'Создайте ключ API', 'Brevo → «SMTP и API» → «Ключи API» → «Создать ключ».', 'https://app.brevo.com/settings/keys/api'],
             ['clipboard-paste', 'Вставьте ключ сюда', 'Ключ начинается с «xkeysib-». Мы храним его зашифрованным.', '']].map(([ic, t, d, href], i) => `
            <li class="p-4 rounded-2xl bg-gray-50 dark:bg-gray-950 border border-gray-200/80 dark:border-gray-800">
              <div class="flex items-center gap-2 font-semibold"><span class="w-6 h-6 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 text-xs flex items-center justify-center">${i + 1}</span>${t}</div>
              <p class="mt-2 text-xs text-gray-500 dark:text-gray-400">${d}</p>
              ${href ? `<a href="${href}" target="_blank" rel="noopener" class="mt-2 inline-flex items-center gap-1 text-xs font-semibold text-blue-600 dark:text-blue-400 hover:underline">Открыть Brevo<i data-lucide="external-link" class="w-3 h-3"></i></a>` : ''}
            </li>`).join('')}
        </ol>
        <form id="mlConnect" class="relative mt-6 flex flex-col sm:flex-row gap-2">
          <label class="sr-only" for="mlKey">Ключ API Brevo</label>
          <input id="mlKey" class="ml-input flex-1 font-mono" placeholder="xkeysib-…" autocomplete="off" spellcheck="false" required>
          <button class="ml-btn primary" type="submit"><i data-lucide="plug" class="w-4 h-4"></i>Подключить</button>
        </form>
        <p class="relative mt-3 text-xs text-gray-400">Нажимая «Подключить», вы подтверждаете, что отправляете письма только людям, давшим согласие, и соблюдаете правила Brevo и законы о персональных данных (<a href="terms.html#t-mail" target="_blank" class="underline">условия</a>).</p>
      </div>
    </div></div>`;
    icons($('#mlApp'));
    $('#mlConnect').addEventListener('submit', async (e) => {
      e.preventDefault();
      const btn = e.target.querySelector('button');
      btn.disabled = true;
      try {
        await api('mailConnect', { apiKey: $('#mlKey').value.trim() });
        await loadAll(true);
        S.view = 'overview';
        render();
        toast('Brevo подключён');
      } catch (err) { toast(errText(err, 'Не удалось подключить')); }
      finally { btn.disabled = false; }
    });
  }

  // ---------- обзор ----------
  function viewOverview(box) {
    const sent = S.campaigns.filter((c) => c.status === 'sent');
    const del = sent.reduce((a, c) => a + c.stats.delivered, 0);
    const opens = sent.reduce((a, c) => a + c.stats.opens, 0);
    const clicks = sent.reduce((a, c) => a + c.stats.clicks, 0);
    const contacts = S.lists.reduce((a, l) => a + l.subscribers, 0);
    const a = S.status.account || {};
    const kpi = (ic, label, value, hint) => `<div class="ml-card p-4"><div class="flex items-center gap-2 text-xs text-gray-500 dark:text-gray-400"><i data-lucide="${ic}" class="w-4 h-4 text-blue-500"></i>${label}</div><div class="mt-2 text-2xl font-semibold tabular-nums">${value}</div>${hint ? `<div class="mt-1 text-xs text-gray-400">${hint}</div>` : ''}</div>`;
    box.innerHTML = `<div class="max-w-6xl mx-auto p-4 sm:p-6 space-y-6 ml-in">
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-3">
        ${kpi('send', a.creditsType === 'sendLimit' ? 'Можно отправить сегодня' : 'Писем на балансе', a.credits == null ? '—' : fmt(a.credits), a.plan === 'free' ? 'бесплатный тариф Brevo' : esc(a.plan || ''))}
        ${kpi('users', 'Контактов в списках', fmt(contacts), `${S.lists.length} ${plural(S.lists.length, 'список', 'списка', 'списков')}`)}
        ${kpi('mail-open', 'Открывают письма', pct(opens, del), `${fmt(sent.length)} ${plural(sent.length, 'рассылка', 'рассылки', 'рассылок')} отправлено`)}
        ${kpi('mouse-pointer-click', 'Кликают по ссылкам', pct(clicks, del), del ? `${fmt(del)} доставлено` : 'после первой рассылки')}
      </div>
      <div class="grid sm:grid-cols-3 gap-3">
        ${[['campaign', 'sparkles', 'Новая рассылка', 'Письмо всем или выбранным спискам'], ['import', 'upload', 'Загрузить контакты', 'Из Excel, CSV или списком адресов'], ['single', 'mail-plus', 'Написать одно письмо', 'Клиенту, партнёру, по счёту']].map(([act, ic, t, d]) => `
          <button type="button" data-quick="${act}" class="ml-card p-4 text-left hover:border-blue-400 dark:hover:border-blue-500/60 transition-colors group">
            <span class="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center group-hover:scale-105 transition-transform"><i data-lucide="${ic}" class="w-5 h-5"></i></span>
            <b class="block mt-3">${t}</b><span class="block text-xs text-gray-500 dark:text-gray-400 mt-0.5">${d}</span></button>`).join('')}
      </div>
      <section><div class="flex items-center justify-between mb-3"><h3 class="font-semibold">Последние рассылки</h3><button type="button" data-view="campaigns" class="text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline">Все</button></div>
        ${S.campaigns.length ? campaignTable(S.campaigns.slice(0, 5)) : emptyCard('send', 'Рассылок пока нет', 'Создайте первую — начните с готового шаблона.')}
      </section>
    </div>`;
  }
  document.addEventListener('click', (e) => {
    const q = e.target.closest('[data-quick]');
    if (!q) return;
    if (q.dataset.quick === 'campaign') newCampaign();
    if (q.dataset.quick === 'single') openEditor({ kind: 'single' });
    if (q.dataset.quick === 'import') importContacts();
  });

  const emptyCard = (ic, t, d) => `<div class="ml-card p-8 text-center"><span class="mx-auto w-12 h-12 rounded-2xl bg-gray-100 dark:bg-gray-800 text-gray-400 flex items-center justify-center"><i data-lucide="${ic}" class="w-6 h-6"></i></span><p class="mt-3 font-semibold">${t}</p><p class="mt-1 text-sm text-gray-500 dark:text-gray-400">${d}</p></div>`;

  // ---------- рассылки ----------
  function when(c) {
    const d = c.sentDate || c.scheduledAt || c.createdAt;
    if (!d) return '';
    const t = new Date(d);
    return Number.isNaN(t.getTime()) ? '' : t.toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  }
  function campaignTable(list) {
    return `<div class="ml-card overflow-hidden"><div class="overflow-x-auto thin-scroll"><table class="w-full text-sm">
      <thead><tr class="text-left text-xs text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-800">
        <th class="px-4 py-3 font-medium">Рассылка</th><th class="px-3 py-3 font-medium">Статус</th><th class="px-3 py-3 font-medium text-right">Доставлено</th><th class="px-3 py-3 font-medium text-right">Открыли</th><th class="px-3 py-3 font-medium text-right">Кликнули</th><th class="px-3 py-3 font-medium text-right">Отписались</th><th class="px-3 py-3"></th></tr></thead>
      <tbody>${list.map((c) => {
        const st = STATUS[c.status] || [c.status || '—', 'bg-gray-500/10 text-gray-500'];
        const s = c.stats;
        const canCancel = c.status === 'queued' || c.status === 'scheduled' || c.status === 'draft';
        return `<tr class="border-b last:border-0 border-gray-100 dark:border-gray-800/70">
          <td class="px-4 py-3 min-w-[220px]"><button type="button" data-stats="${c.id}" class="block text-left font-semibold truncate max-w-[340px] hover:text-blue-600 dark:hover:text-blue-400">${esc(c.subject || c.name)}</button><span class="text-xs text-gray-400">${esc(when(c))}${c.name && c.name !== c.subject ? ` · ${esc(c.name)}` : ''}</span></td>
          <td class="px-3 py-3"><span class="ml-chip ${st[1]}">${esc(st[0])}</span></td>
          <td class="px-3 py-3 text-right tabular-nums">${c.status === 'sent' ? fmt(s.delivered) : '—'}</td>
          <td class="px-3 py-3 text-right tabular-nums">${c.status === 'sent' ? `${fmt(s.opens)} <span class="text-xs text-gray-400">${pct(s.opens, s.delivered)}</span>` : '—'}</td>
          <td class="px-3 py-3 text-right tabular-nums">${c.status === 'sent' ? `${fmt(s.clicks)} <span class="text-xs text-gray-400">${pct(s.clicks, s.delivered)}</span>` : '—'}</td>
          <td class="px-3 py-3 text-right tabular-nums">${c.status === 'sent' ? fmt(s.unsubscribed) : '—'}</td>
          <td class="px-3 py-3 text-right">${canCancel ? `<button type="button" data-cancel="${c.id}" class="text-xs font-semibold text-rose-600 hover:underline">Отменить</button>` : ''}</td>
        </tr>`;
      }).join('')}</tbody></table></div></div>`;
  }

  function showStats(c) {
    if (!c) return;
    const s = c.stats;
    const lists = S.lists.filter((l) => (c.listIds || []).includes(l.id)).map((l) => esc(l.name)).join(', ');
    const cell = (label, v, of, hint) => `<div class="p-3 rounded-2xl bg-gray-50 dark:bg-gray-950 border border-gray-200/80 dark:border-gray-800"><div class="text-xs text-gray-500">${label}</div><div class="mt-1 text-xl font-semibold tabular-nums">${fmt(v)}</div><div class="text-xs text-gray-400">${of != null ? pct(v, of) : ''}${hint ? ` ${hint}` : ''}</div></div>`;
    const sent = c.status === 'sent';
    modal({
      title: c.subject || c.name,
      wide: true,
      body: `<p class="text-sm text-gray-500 dark:text-gray-400">${esc((STATUS[c.status] || [c.status])[0])} · ${esc(when(c))}${lists ? ` · ${lists}` : ''}</p>
        ${sent ? `<div class="mt-4 grid grid-cols-2 sm:grid-cols-4 gap-2">${cell('Отправлено', s.sent)}${cell('Доставлено', s.delivered, s.sent)}${cell('Открыли', s.opens, s.delivered, 'уникальных')}${cell('Кликнули', s.clicks, s.delivered, 'уникальных')}${cell('Отписались', s.unsubscribed, s.delivered)}${cell('Не доставлено', s.bounces, s.sent, 'отказы')}${cell('Жалобы на спам', s.complaints, s.delivered)}${cell('Кликов от открывших', s.clicks, s.opens)}</div>
        ${s.complaints && s.delivered && s.complaints / s.delivered > 0.001 ? '<p class="mt-3 p-3 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-sm">Жалоб на спам больше 0,1% — Gmail и другие сервисы могут начать отправлять ваши письма в спам. Пишите только тем, кто сам подписался, и чистите списки от неактивных.</p>' : ''}
        ${s.bounces && s.sent && s.bounces / s.sent > 0.05 ? '<p class="mt-3 p-3 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 text-sm">Много недоставленных писем — в списке есть несуществующие адреса. Brevo сам исключит их из следующих рассылок.</p>' : ''}
        <p class="mt-3 text-xs text-gray-400">Открытия считаются приблизительно: некоторые почтовые программы (например, Apple Mail) открывают письма автоматически.</p>`
        : '<p class="mt-4 text-sm text-gray-500">Статистика появится после отправки.</p>'}`,
      actions: [{ label: 'Отчёт в Brevo', kind: 'ghost', value: 'brevo' }, { label: 'Готово', kind: 'primary', value: 'ok' }],
    }).then((v) => { if (v === 'brevo') window.open(`https://app.brevo.com/marketing-campaign/report/${encodeURIComponent(c.id)}`, '_blank', 'noopener'); });
  }

  function viewCampaigns(box) {
    box.innerHTML = `<div class="max-w-6xl mx-auto p-4 sm:p-6 space-y-6 ml-in">
      <div class="flex flex-wrap items-center gap-3"><div class="flex-1 min-w-0"><h2 class="text-lg font-semibold">Рассылки</h2><p class="text-sm text-gray-500 dark:text-gray-400">Черновики хранятся в Blocko, отправленные — в Brevo вместе со статистикой.</p></div>
        <button type="button" data-quick="campaign" class="ml-btn primary"><i data-lucide="plus" class="w-4 h-4"></i>Новая рассылка</button></div>
      ${S.drafts.length ? `<section><h3 class="text-sm font-semibold text-gray-500 dark:text-gray-400 mb-2">Черновики</h3><div class="grid sm:grid-cols-2 xl:grid-cols-3 gap-3">${S.drafts.map((d) => `
        <div class="ml-card p-4 flex flex-col gap-2 group">
          <div class="flex items-center gap-2 text-xs text-gray-400"><i data-lucide="${d.kind === 'single' ? 'mail' : 'send'}" class="w-3.5 h-3.5"></i>${d.kind === 'single' ? 'Одно письмо' : 'Рассылка'} · ${d.updatedAt ? new Date(d.updatedAt).toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }) : ''}</div>
          <b class="font-semibold line-clamp-2">${esc(d.subject || d.name || 'Без темы')}</b>
          <div class="mt-auto pt-2 flex gap-2"><button type="button" data-open-draft="${esc(d.id)}" class="ml-btn ghost !h-9 flex-1">Открыть</button><button type="button" data-copy-draft="${esc(d.id)}" class="ml-btn ghost !h-9" title="Копия"><i data-lucide="copy" class="w-4 h-4"></i></button><button type="button" data-del-draft="${esc(d.id)}" class="ml-btn danger !h-9" title="Удалить"><i data-lucide="trash-2" class="w-4 h-4"></i></button></div>
        </div>`).join('')}</div></section>` : ''}
      <section><h3 class="text-sm font-semibold text-gray-500 dark:text-gray-400 mb-2">В Brevo</h3>${S.campaigns.length ? campaignTable(S.campaigns) : emptyCard('send', 'Отправленных рассылок нет', 'Создайте рассылку — статистика появится здесь.')}</section>
    </div>`;
  }
  document.addEventListener('click', async (e) => {
    const o = e.target.closest('[data-open-draft]');
    if (o) { const d = S.drafts.find((x) => x.id === o.dataset.openDraft); if (d) openEditor(d); return; }
    const cp = e.target.closest('[data-copy-draft]');
    if (cp) { const d = S.drafts.find((x) => x.id === cp.dataset.copyDraft); if (d) openEditor({ ...JSON.parse(JSON.stringify(d)), id: null, brevoId: null, subject: `${d.subject || ''} (копия)` }); return; }
    const del = e.target.closest('[data-del-draft]');
    if (del) {
      if (!(await modal({ title: 'Удалить черновик?', body: '<p class="text-sm text-gray-500">Письмо удалится из Blocko. Отправленные рассылки в Brevo это не затронет.</p>', actions: [{ label: 'Отмена', value: '' }, { label: 'Удалить', kind: 'danger', value: 'y' }] }))) return;
      await draftsRef().doc(del.dataset.delDraft).delete().catch(() => {});
      S.drafts = S.drafts.filter((x) => x.id !== del.dataset.delDraft);
      render(); toast('Черновик удалён');
      return;
    }
    const st = e.target.closest('[data-stats]');
    if (st) { showStats(S.campaigns.find((c) => String(c.id) === st.dataset.stats)); return; }
    const cancel = e.target.closest('[data-cancel]');
    if (cancel) {
      if (!(await modal({ title: 'Отменить рассылку?', body: '<p class="text-sm text-gray-500">Запланированная рассылка будет удалена в Brevo и не отправится.</p>', actions: [{ label: 'Не отменять', value: '' }, { label: 'Отменить рассылку', kind: 'danger', value: 'y' }] }))) return;
      try { await api('mailCampaignDelete', { id: Number(cancel.dataset.cancel) }); S.campaigns = S.campaigns.filter((c) => String(c.id) !== cancel.dataset.cancel); render(); toast('Рассылка отменена'); }
      catch (err) { toast(errText(err, 'Не получилось отменить')); }
    }
  });

  async function newCampaign() {
    const v = await modal({
      title: 'Новая рассылка',
      body: `<p class="text-sm text-gray-500 dark:text-gray-400 mb-4">С чего начнём? Шаблон можно полностью изменить.</p><div class="grid gap-2">${[['news', 'newspaper', 'Новости компании', 'Шапка, обложка, текст, кнопка и карточки'], ['promo', 'badge-percent', 'Акция или скидка', 'Крупный заголовок, промокод, товары'], ['letter', 'file-text', 'Простое письмо', 'Только текст — как обычное письмо']].map(([k, ic, t, d]) => `
        <button type="button" data-v="${k}" class="flex items-center gap-3 p-3 rounded-2xl border border-gray-200 dark:border-gray-800 hover:border-blue-400 text-left"><span class="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center flex-none"><i data-lucide="${ic}" class="w-5 h-5"></i></span><span><b class="block text-sm">${t}</b><span class="block text-xs text-gray-500">${d}</span></span></button>`).join('')}</div>`,
      actions: [{ label: 'Отмена', value: '' }],
    });
    if (v) openEditor({ kind: 'campaign', template: v });
  }

  // ---------- контакты ----------
  async function loadContacts(reset) {
    const c = S.contacts;
    if (!c.listId) return;
    c.loading = true;
    try {
      const r = await api('mailContacts', { listId: c.listId, limit: 200, offset: reset ? 0 : c.items.length });
      c.items = reset ? r.contacts : c.items.concat(r.contacts);
      c.count = r.count;
    } finally { c.loading = false; }
  }

  function viewContacts(box) {
    const c = S.contacts;
    if (!c.listId && S.lists[0]) { c.listId = S.lists[0].id; loadContacts(true).then(() => S.view === 'contacts' && !S.editor && render()).catch((e) => toast(errText(e, 'Не удалось загрузить контакты'))); }
    const list = S.lists.find((l) => l.id === c.listId);
    const q = c.q.toLowerCase();
    const items = c.items.filter((x) => !q || `${x.email} ${x.firstName} ${x.lastName}`.toLowerCase().includes(q));
    box.innerHTML = `<div class="max-w-6xl mx-auto p-4 sm:p-6 ml-in">
      <div class="flex flex-wrap items-center gap-3 mb-5"><div class="flex-1 min-w-0"><h2 class="text-lg font-semibold">Контакты</h2><p class="text-sm text-gray-500 dark:text-gray-400">Хранятся в вашем Brevo. Отписавшимся рассылки не уходят — Brevo следит за этим сам.</p></div>
        <button type="button" data-quick="import" class="ml-btn ghost"><i data-lucide="upload" class="w-4 h-4"></i>Загрузить</button>
        <button type="button" id="mlAddContact" class="ml-btn primary" ${S.lists.length ? '' : 'disabled'}><i data-lucide="user-plus" class="w-4 h-4"></i>Добавить</button></div>
      <div class="grid lg:grid-cols-[250px_1fr] gap-4">
        <div class="ml-card p-2 h-fit">
          ${S.lists.map((l) => `<button type="button" data-list="${l.id}" class="w-full flex items-center gap-2 px-3 h-10 rounded-xl text-sm text-left ${l.id === c.listId ? 'bg-blue-500/10 text-blue-600 dark:text-blue-400 font-semibold' : 'hover:bg-gray-100 dark:hover:bg-gray-800'}"><i data-lucide="list" class="w-4 h-4 flex-none"></i><span class="truncate flex-1">${esc(l.name)}</span><span class="text-xs tabular-nums opacity-60">${fmt(l.subscribers)}</span></button>`).join('')}
          <button type="button" id="mlNewList" class="w-full flex items-center gap-2 px-3 h-10 rounded-xl text-sm text-gray-500 hover:text-blue-600 hover:bg-gray-100 dark:hover:bg-gray-800"><i data-lucide="plus" class="w-4 h-4"></i>Новый список</button>
        </div>
        <div class="ml-card overflow-hidden min-w-0">
          ${list ? `<div class="p-3 flex flex-wrap items-center gap-2 border-b border-gray-100 dark:border-gray-800">
            <b class="px-1">${esc(list.name)}</b><span class="text-xs text-gray-400">${fmt(c.count)} ${plural(c.count, 'контакт', 'контакта', 'контактов')}${list.blacklisted ? ` · ${fmt(list.blacklisted)} отписались` : ''}</span>
            <span class="flex-1"></span>
            <input id="mlSearch" class="ml-input !h-9 !w-48" placeholder="Поиск" value="${esc(c.q)}">
            <button type="button" id="mlRenameList" class="bl-icon-btn" title="Переименовать список" aria-label="Переименовать список"><i data-lucide="pencil" class="w-4 h-4"></i></button>
            <button type="button" id="mlDelList" class="bl-icon-btn" title="Удалить список" aria-label="Удалить список"><i data-lucide="trash-2" class="w-4 h-4"></i></button>
          </div>
          ${c.sel.size ? `<div class="px-4 py-2 flex items-center gap-3 bg-blue-500/5 text-sm"><b>${c.sel.size}</b> выбрано<button type="button" id="mlRemoveSel" class="ml-auto text-sm font-semibold text-rose-600 hover:underline">Убрать из списка</button><button type="button" id="mlMailSel" class="text-sm font-semibold text-blue-600 dark:text-blue-400 hover:underline">Написать письмо</button></div>` : ''}
          <div class="overflow-x-auto thin-scroll"><table class="w-full text-sm"><thead><tr class="text-left text-xs text-gray-500 dark:text-gray-400 border-b border-gray-100 dark:border-gray-800"><th class="pl-4 py-2.5 w-8"><input type="checkbox" id="mlSelAll" aria-label="Выбрать все"></th><th class="px-3 py-2.5 font-medium">Почта</th><th class="px-3 py-2.5 font-medium">Имя</th><th class="px-3 py-2.5 font-medium">Статус</th></tr></thead>
          <tbody>${items.map((x) => `<tr class="border-b last:border-0 border-gray-100 dark:border-gray-800/70"><td class="pl-4 py-2.5"><input type="checkbox" data-sel="${esc(x.email)}" ${c.sel.has(x.email) ? 'checked' : ''} aria-label="Выбрать ${esc(x.email)}"></td><td class="px-3 py-2.5 font-medium">${esc(x.email)}</td><td class="px-3 py-2.5 text-gray-500 dark:text-gray-400">${esc(`${x.firstName} ${x.lastName}`.trim()) || '—'}</td><td class="px-3 py-2.5">${x.unsubscribed ? '<span class="ml-chip bg-rose-500/10 text-rose-600 dark:text-rose-400">отписался</span>' : '<span class="ml-chip bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">подписан</span>'}</td></tr>`).join('') || (c.loading ? [58, 44, 66, 50, 40].map((w) => `<tr class="border-b last:border-0 border-gray-100 dark:border-gray-800/70" aria-hidden="true"><td class="pl-4 py-3"><span class="bl-sk w-4 h-4 rounded"></span></td><td class="px-3 py-3"><span class="bl-sk h-3.5" style="width:${w + 20}%"></span></td><td class="px-3 py-3"><span class="bl-sk h-3.5 w-24"></span></td><td class="px-3 py-3"><span class="bl-sk h-5 w-20 rounded-full"></span></td></tr>`).join('') : '<tr><td colspan="4" class="px-4 py-10 text-center text-sm text-gray-500">В списке нет контактов — загрузите файл или добавьте вручную.</td></tr>')}</tbody></table></div>
          ${c.items.length < c.count ? `<div class="p-3 text-center"><button type="button" id="mlMore" class="ml-btn ghost !h-9">Показать ещё</button></div>` : ''}` : `<div class="p-10 text-center"><p class="font-semibold">Создайте первый список</p><p class="text-sm text-gray-500 mt-1">Например: «Клиенты», «Подписчики сайта», «Партнёры».</p></div>`}
        </div>
      </div></div>`;
    const s = $('#mlSearch', box);
    if (s) s.addEventListener('input', (e) => { c.q = e.target.value; const pos = e.target.selectionStart; viewContacts(box); icons(box); const n = $('#mlSearch', box); n.focus(); n.setSelectionRange(pos, pos); });
  }

  async function askListName(title, value) {
    const v = await modal({ title, body: `<label class="ml-label" for="mlListName">Название</label><input id="mlListName" class="ml-input" maxlength="80" value="${esc(value || '')}" placeholder="Например: Клиенты">`, actions: [{ label: 'Отмена', value: '' }, { label: 'Сохранить', kind: 'primary', value: 'ok' }],
      onMount: (el) => { el.collect = () => $('#mlListName', el).value.trim(); el.validate = () => !!$('#mlListName', el).value.trim(); $('#mlListName', el).addEventListener('keydown', (e) => { if (e.key === 'Enter') el.querySelector('[data-v="ok"]').click(); }); } });
    return v || null;
  }

  document.addEventListener('click', async (e) => {
    if (S.view !== 'contacts' || S.editor) return;
    const c = S.contacts;
    const l = e.target.closest('[data-list]');
    if (l) { c.listId = Number(l.dataset.list); c.items = []; c.sel.clear(); c.q = ''; render(); await loadContacts(true).catch((er) => toast(errText(er, 'Ошибка'))); render(); return; }
    if (e.target.closest('#mlNewList')) {
      const name = await askListName('Новый список');
      if (!name) return;
      try { const r = await api('mailListSave', { name }); S.lists.unshift({ id: r.id, name, subscribers: 0, blacklisted: 0 }); c.listId = r.id; c.items = []; c.count = 0; render(); toast('Список создан'); } catch (er) { toast(errText(er, 'Не удалось создать')); }
      return;
    }
    if (e.target.closest('#mlRenameList')) {
      const list = S.lists.find((x) => x.id === c.listId);
      const name = await askListName('Переименовать список', list && list.name);
      if (!name) return;
      try { await api('mailListSave', { id: c.listId, name }); list.name = name; render(); } catch (er) { toast(errText(er, 'Не удалось')); }
      return;
    }
    if (e.target.closest('#mlDelList')) {
      const list = S.lists.find((x) => x.id === c.listId);
      if (!(await modal({ title: 'Удалить список?', body: `<p class="text-sm text-gray-500">Список «${esc(list.name)}» удалится в Brevo. Сами контакты останутся в аккаунте Brevo.</p>`, actions: [{ label: 'Отмена', value: '' }, { label: 'Удалить', kind: 'danger', value: 'y' }] }))) return;
      try { await api('mailListDelete', { id: c.listId }); S.lists = S.lists.filter((x) => x.id !== c.listId); c.listId = null; c.items = []; render(); toast('Список удалён'); } catch (er) { toast(errText(er, 'Не удалось удалить')); }
      return;
    }
    if (e.target.closest('#mlMore')) { await loadContacts(false).catch(() => {}); render(); return; }
    if (e.target.closest('#mlAddContact')) { addContact(); return; }
    if (e.target.closest('#mlRemoveSel')) {
      try { await api('mailContactsRemove', { listId: c.listId, emails: [...c.sel] }); c.items = c.items.filter((x) => !c.sel.has(x.email)); c.count -= c.sel.size; c.sel.clear(); render(); toast('Убрано из списка'); } catch (er) { toast(errText(er, 'Не получилось')); }
      return;
    }
    if (e.target.closest('#mlMailSel')) {
      const to = c.items.filter((x) => c.sel.has(x.email)).slice(0, 50).map((x) => ({ email: x.email, name: `${x.firstName} ${x.lastName}`.trim() }));
      openEditor({ kind: 'single', to });
    }
  });
  document.addEventListener('change', (e) => {
    if (S.view !== 'contacts' || S.editor) return;
    const c = S.contacts;
    if (e.target.id === 'mlSelAll') { c.items.forEach((x) => (e.target.checked ? c.sel.add(x.email) : c.sel.delete(x.email))); render(); }
    if (e.target.dataset && e.target.dataset.sel) { if (e.target.checked) c.sel.add(e.target.dataset.sel); else c.sel.delete(e.target.dataset.sel); render(); }
  });

  const listOptions = (sel) => S.lists.map((l) => `<option value="${l.id}" ${l.id === sel ? 'selected' : ''}>${esc(l.name)}</option>`).join('');
  const consentBox = `<label class="mt-4 flex items-start gap-2.5 p-3 rounded-xl bg-amber-500/5 border border-amber-500/20 text-sm cursor-pointer"><input type="checkbox" id="mlConsent" class="mt-0.5 w-4 h-4 accent-blue-600"><span>Эти люди дали согласие получать письма от моей компании. <span class="text-gray-500">Отправка без согласия нарушает закон и правила Brevo — аккаунт могут заблокировать.</span></span></label>`;

  async function addContact() {
    const v = await modal({
      title: 'Добавить контакт',
      body: `<div class="space-y-3"><div><label class="ml-label" for="mcE">Почта</label><input id="mcE" type="email" class="ml-input" placeholder="client@gmail.com"></div>
        <div class="grid grid-cols-2 gap-3"><div><label class="ml-label" for="mcF">Имя</label><input id="mcF" class="ml-input" maxlength="80"></div><div><label class="ml-label" for="mcL">Фамилия</label><input id="mcL" class="ml-input" maxlength="80"></div></div>
        <div><label class="ml-label" for="mcList">Список</label><select id="mcList" class="ml-input">${listOptions(S.contacts.listId)}</select></div>${consentBox}</div>`,
      actions: [{ label: 'Отмена', value: '' }, { label: 'Добавить', kind: 'primary', value: 'ok' }],
      onMount: (el) => {
        el.validate = () => { if (!/^\S+@\S+\.\S+$/.test($('#mcE', el).value.trim())) { toast('Проверьте почту'); return false; } if (!$('#mlConsent', el).checked) { toast('Подтвердите согласие получателя'); return false; } return true; };
        el.collect = () => ({ email: $('#mcE', el).value.trim(), firstName: $('#mcF', el).value.trim(), lastName: $('#mcL', el).value.trim(), listId: Number($('#mcList', el).value) });
      },
    });
    if (!v) return;
    try {
      await api('mailImport', { listId: v.listId, consent: true, contacts: [v] });
      if (v.listId === S.contacts.listId) { S.contacts.items.unshift({ email: v.email.toLowerCase(), firstName: v.firstName, lastName: v.lastName, unsubscribed: false }); S.contacts.count++; }
      const l = S.lists.find((x) => x.id === v.listId); if (l) l.subscribers++;
      render(); toast('Контакт добавлен');
    } catch (e) { toast(errText(e, 'Не удалось добавить')); }
  }

  /** Разбор CSV/TSV/списка адресов: находим колонку почты и имени */
  function parseContacts(text) {
    const lines = String(text || '').replace(/^﻿/, '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
    if (!lines.length) return { rows: [], bad: 0 };
    const delim = ['\t', ';', ','].map((d) => [d, lines.slice(0, 20).reduce((a, l) => a + (l.split(d).length - 1), 0)]).sort((a, b) => b[1] - a[1])[0];
    const split = (l) => (delim[1] ? l.split(delim[0]) : [l]).map((x) => x.trim().replace(/^"(.*)"$/, '$1').trim());
    const emailRe = /^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i;
    let head = split(lines[0]).map((h) => h.toLowerCase());
    const hasHead = !head.some((h) => emailRe.test(h));
    const find = (re) => head.findIndex((h) => re.test(h));
    let ei = hasHead ? find(/e-?mail|почта|пошта|адрес/) : -1;
    let fi = hasHead ? find(/^(имя|ім.я|first|name|firstname|first name|імʼя)$|имя|first/) : -1;
    let li = hasHead ? find(/фамил|прізвищ|last|surname/) : -1;
    const body = hasHead ? lines.slice(1) : lines;
    const rows = []; let bad = 0;
    body.forEach((l) => {
      const cells = split(l);
      let idx = ei;
      if (idx < 0) idx = cells.findIndex((x) => emailRe.test(x));
      const email = (cells[idx] || '').toLowerCase();
      if (!emailRe.test(email)) { bad++; return; }
      let first = fi >= 0 ? cells[fi] || '' : '';
      let last = li >= 0 ? cells[li] || '' : '';
      if (!hasHead && cells.length > 1 && !first) { const other = cells.filter((x, i) => i !== idx && x); [first, last] = [other[0] || '', other[1] || '']; }
      if (fi >= 0 && li < 0 && first.includes(' ')) { const p = first.split(/\s+/); first = p[0]; last = p.slice(1).join(' '); }
      rows.push({ email, firstName: first.slice(0, 80), lastName: last.slice(0, 80) });
    });
    const seen = new Set();
    const uniq = rows.filter((r) => !seen.has(r.email) && seen.add(r.email));
    return { rows: uniq, bad, dup: rows.length - uniq.length };
  }

  async function importContacts() {
    let parsed = { rows: [] };
    const v = await modal({
      title: 'Загрузить контакты',
      wide: true,
      body: `<p class="text-sm text-gray-500 dark:text-gray-400">Файл CSV из Excel или Google Таблиц, или просто вставьте адреса — по одному в строке. Колонки «почта», «имя», «фамилия» найдём сами.</p>
        <label class="mt-4 flex items-center justify-center gap-2 h-20 rounded-2xl border-2 border-dashed border-gray-300 dark:border-gray-700 text-sm font-semibold text-gray-500 hover:border-blue-400 hover:text-blue-600 cursor-pointer"><i data-lucide="file-up" class="w-5 h-5"></i><span id="miFileName">Выбрать файл .csv или .txt</span><input type="file" id="miFile" accept=".csv,.txt,.tsv,text/csv,text/plain" class="hidden"></label>
        <label class="ml-label mt-4" for="miText">…или вставьте сюда</label><textarea id="miText" class="ml-input font-mono text-xs" placeholder="email;имя&#10;anna@gmail.com;Анна&#10;oleg@ukr.net;Олег"></textarea>
        <div id="miSummary" class="mt-3 text-sm"></div>
        <div class="mt-4 grid sm:grid-cols-2 gap-3"><div><label class="ml-label" for="miList">В список</label><select id="miList" class="ml-input">${listOptions(S.contacts.listId)}<option value="new">+ Новый список…</option></select></div><div id="miNewWrap" class="hidden"><label class="ml-label" for="miNew">Название нового списка</label><input id="miNew" class="ml-input" maxlength="80" placeholder="Например: Клиенты 2026"></div></div>
        ${consentBox}`,
      actions: [{ label: 'Отмена', value: '' }, { label: 'Загрузить', kind: 'primary', value: 'ok' }],
      onMount: (el) => {
        const sum = () => {
          parsed = parseContacts($('#miText', el).value);
          $('#miSummary', el).innerHTML = parsed.rows.length
            ? `<div class="p-3 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">Найдено <b>${fmt(parsed.rows.length)}</b> ${plural(parsed.rows.length, 'адрес', 'адреса', 'адресов')}${parsed.bad ? ` · пропустим ${parsed.bad} ${plural(parsed.bad, 'строку', 'строки', 'строк')} без почты` : ''}${parsed.dup ? ` · ${parsed.dup} ${plural(parsed.dup, 'повтор', 'повтора', 'повторов')}` : ''}</div>
               <div class="mt-2 text-xs text-gray-500">${parsed.rows.slice(0, 3).map((r) => `${esc(r.email)}${r.firstName ? ` — ${esc(r.firstName)} ${esc(r.lastName)}` : ''}`).join('<br>')}${parsed.rows.length > 3 ? '<br>…' : ''}</div>`
            : ($('#miText', el).value.trim() ? '<div class="p-3 rounded-xl bg-rose-500/10 text-rose-600">Адресов почты не нашли — проверьте файл.</div>' : '');
        };
        $('#miText', el).addEventListener('input', sum);
        $('#miFile', el).addEventListener('change', (e) => {
          const f = e.target.files[0];
          if (!f) return;
          if (f.size > 15 * 1024 * 1024) { toast('Файл больше 15 МБ — разделите его'); return; }
          $('#miFileName', el).textContent = f.name;
          const rd = new FileReader();
          rd.onload = () => { $('#miText', el).value = String(rd.result || ''); sum(); };
          rd.readAsText(f);
        });
        const listSel = $('#miList', el);
        const toggleNew = () => $('#miNewWrap', el).classList.toggle('hidden', listSel.value !== 'new');
        listSel.addEventListener('change', toggleNew);
        if (!S.lists.length) { listSel.value = 'new'; toggleNew(); }
        el.validate = () => {
          if (!parsed.rows.length) { toast('Нет адресов для загрузки'); return false; }
          if (listSel.value === 'new' && !$('#miNew', el).value.trim()) { toast('Назовите новый список'); return false; }
          if (!$('#mlConsent', el).checked) { toast('Подтвердите согласие получателей'); return false; }
          return true;
        };
        el.collect = () => ({ list: listSel.value, newName: $('#miNew', el).value.trim() });
      },
    });
    if (!v) return;
    try {
      let listId = Number(v.list);
      if (v.list === 'new') { const r = await api('mailListSave', { name: v.newName }); listId = r.id; S.lists.unshift({ id: listId, name: v.newName, subscribers: 0, blacklisted: 0 }); }
      let done = 0;
      for (let i = 0; i < parsed.rows.length; i += 5000) {
        const part = parsed.rows.slice(i, i + 5000);
        toast(`Загружаем: ${fmt(done)} из ${fmt(parsed.rows.length)}…`);
        const r = await api('mailImport', { listId, consent: true, contacts: part });
        done += r.imported;
      }
      S.view = 'contacts'; S.contacts.listId = listId; S.contacts.items = []; S.contacts.sel.clear();
      render();
      toast(`Готово: ${fmt(done)} ${plural(done, 'контакт', 'контакта', 'контактов')} отправлено в Brevo. Большие файлы Brevo обрабатывает до пары минут.`);
      setTimeout(async () => { await loadAll(false).catch(() => {}); await loadContacts(true).catch(() => {}); if (S.view === 'contacts' && !S.editor) render(); }, 4000);
    } catch (e) { toast(errText(e, 'Не удалось загрузить контакты')); }
  }

  // ---------- отправители ----------
  function viewSenders(box) {
    box.innerHTML = `<div class="max-w-3xl mx-auto p-4 sm:p-6 space-y-5 ml-in">
      <div><h2 class="text-lg font-semibold">Отправители</h2><p class="text-sm text-gray-500 dark:text-gray-400">От чьего имени и с какой почты уходят письма. Новый адрес Brevo подтверждает кодом из письма.</p></div>
      <div class="ml-card divide-y divide-gray-100 dark:divide-gray-800">${S.senders.map((s) => `<div class="p-4 flex items-center gap-3"><span class="w-10 h-10 rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 flex items-center justify-center flex-none font-bold">${esc((s.name || s.email)[0].toUpperCase())}</span><div class="min-w-0 flex-1"><b class="block truncate">${esc(s.name)}</b><span class="block text-sm text-gray-500 truncate">${esc(s.email)}</span></div>${s.active ? '<span class="ml-chip bg-emerald-500/10 text-emerald-600 dark:text-emerald-400">подтверждён</span>' : '<a href="https://app.brevo.com/senders/list" target="_blank" rel="noopener" class="ml-chip bg-amber-500/10 text-amber-600 dark:text-amber-400">ждёт подтверждения</a>'}</div>`).join('') || '<div class="p-6 text-sm text-gray-500 text-center">Отправителей пока нет — добавьте ниже.</div>'}</div>
      <form id="mlSenderForm" class="ml-card p-4 grid sm:grid-cols-[1fr_1fr_auto] gap-2 items-end">
        <div><label class="ml-label" for="msN">Имя отправителя</label><input id="msN" class="ml-input" maxlength="70" placeholder="Chernov Agency" required></div>
        <div><label class="ml-label" for="msE">Почта</label><input id="msE" type="email" class="ml-input" placeholder="hello@company.ua или name@gmail.com" required></div>
        <button class="ml-btn primary" type="submit"><i data-lucide="plus" class="w-4 h-4"></i>Добавить</button>
      </form>
      <div class="p-4 rounded-2xl bg-blue-500/5 border border-blue-500/15 text-sm text-gray-600 dark:text-gray-300 flex gap-3"><i data-lucide="lightbulb" class="w-5 h-5 text-blue-500 flex-none"></i><div>Подойдёт и обычная почта, например @gmail.com или @ukr.net. Если у компании есть свой домен — с ним письма реже попадают в «Промоакции» и спам: подключите домен в Brevo → «Отправители, домены и IP».</div></div>
    </div>`;
    $('#mlSenderForm', box).addEventListener('submit', async (e) => {
      e.preventDefault();
      try {
        await api('mailSenderAdd', { name: $('#msN').value.trim(), email: $('#msE').value.trim() });
        S.senders = (await api('mailSenders')).senders;
        render();
        toast('Brevo отправил код подтверждения на эту почту');
      } catch (er) { toast(errText(er, 'Не удалось добавить')); }
    });
  }

  // ---------- подключение / настройки ----------
  function viewSettings(box) {
    const a = S.status.account || {};
    box.innerHTML = `<div class="max-w-3xl mx-auto p-4 sm:p-6 space-y-5 ml-in">
      <h2 class="text-lg font-semibold">Подключение Brevo</h2>
      <div class="ml-card p-5 grid sm:grid-cols-2 gap-4 text-sm">
        <div><div class="text-gray-500">Аккаунт</div><b>${esc(a.company || a.name || '—')}</b><div class="text-gray-500">${esc(a.email || '')}</div></div>
        <div><div class="text-gray-500">Тариф</div><b>${esc(a.plan === 'free' ? 'Бесплатный' : a.plan || '—')}</b><div class="text-gray-500">${a.credits == null ? '' : `${fmt(a.credits)} ${a.creditsType === 'sendLimit' ? 'писем осталось сегодня' : 'писем на балансе'}`}</div></div>
        <div><div class="text-gray-500">Ключ API</div><b class="font-mono">xkeysib-…${esc(S.status.tail || '')}</b><div class="text-gray-500">хранится зашифрованным, в браузер не передаётся</div></div>
        <div class="flex sm:justify-end items-end gap-2"><a class="ml-btn ghost" href="https://app.brevo.com" target="_blank" rel="noopener"><i data-lucide="external-link" class="w-4 h-4"></i>Brevo</a><button type="button" id="mlDisconnect" class="ml-btn danger">Отключить</button></div>
      </div>
      <p class="text-xs text-gray-400">Отключение удаляет ключ из Blocko. Контакты, рассылки и статистика остаются в вашем аккаунте Brevo.</p>
    </div>`;
    $('#mlDisconnect', box).addEventListener('click', async () => {
      if (!(await modal({ title: 'Отключить Brevo?', body: '<p class="text-sm text-gray-500">Ключ удалится из Blocko. Черновики писем останутся.</p>', actions: [{ label: 'Отмена', value: '' }, { label: 'Отключить', kind: 'danger', value: 'y' }] }))) return;
      await api('mailDisconnect').catch(() => {});
      S.status = { connected: false };
      render();
    });
  }

  // ---------- одно письмо ----------
  function viewSingle() { openEditor({ kind: 'single' }); }

  // =================================================================
  // Редактор письма
  // =================================================================
  function openEditor(src) {
    const brand = { company: (S.status.account && S.status.account.company) || '' };
    const base = src.doc ? src : { ...src, doc: H.template(src.template || 'letter', brand) };
    const active = S.senders.find((s) => s.active) || S.senders[0];
    S.editor = {
      id: base.id || null, kind: base.kind || 'campaign', brevoId: base.brevoId || null,
      name: base.name || '', subject: base.subject || '', previewText: base.previewText || '',
      senderId: base.senderId || (active && active.id) || null, replyTo: base.replyTo || '',
      listIds: base.listIds || (S.lists[0] ? [S.lists[0].id] : []), to: base.to || [],
      doc: base.doc, tab: 'settings', sel: null, device: 'desktop', dirty: !base.id,
    };
    if (!S.editor.doc.design) S.editor.doc.design = { ...H.DEFAULT_DESIGN };
    if (!S.editor.doc.footer) S.editor.doc.footer = { company: brand.company };
    render();
  }

  const E = () => S.editor;
  function closeEditor() { S.editor = null; render(); }

  function renderEditor() {
    const e = E();
    const single = e.kind === 'single';
    $('#mlApp').innerHTML = `<div class="flex-1 min-w-0 flex flex-col">
      <div class="flex-shrink-0 px-3 sm:px-5 h-14 flex items-center gap-2 border-b border-gray-200/80 dark:border-gray-800 bg-white/70 dark:bg-gray-950/70">
        <button type="button" id="meBack" class="bl-icon-btn" title="Назад" aria-label="Назад"><i data-lucide="arrow-left" class="w-5 h-5"></i></button>
        <div class="min-w-0 flex-1"><b class="block truncate text-sm">${esc(e.subject || (single ? 'Новое письмо' : 'Новая рассылка'))}</b><span class="block text-[11px] text-gray-400" id="meSaved">${single ? 'Одно письмо' : 'Рассылка'} · ${e.dirty ? 'не сохранено' : 'сохранено'}</span></div>
        <button type="button" id="meSave" class="ml-btn ghost !h-9 hidden sm:inline-flex"><i data-lucide="save" class="w-4 h-4"></i>Сохранить</button>
        <button type="button" id="meTest" class="ml-btn ghost !h-9" title="Отправить тестовое письмо себе"><i data-lucide="flask-conical" class="w-4 h-4"></i><span class="hidden md:inline">Тест</span></button>
        ${single ? '' : '<button type="button" id="meSchedule" class="ml-btn ghost !h-9" title="Запланировать"><i data-lucide="calendar-clock" class="w-4 h-4"></i><span class="hidden md:inline">Запланировать</span></button>'}
        <button type="button" id="meSend" class="ml-btn primary !h-9"><i data-lucide="send" class="w-4 h-4"></i>Отправить</button>
      </div>
      <div class="flex-1 min-h-0 flex flex-col lg:flex-row">
        <div class="lg:w-[400px] flex-shrink-0 flex flex-col min-h-0 max-h-[50vh] lg:max-h-none border-b lg:border-b-0 lg:border-r border-gray-200/80 dark:border-gray-800 bg-white/50 dark:bg-gray-950/50">
          <div class="p-3"><div class="ml-seg" style="grid-template-columns:repeat(3,1fr)">${[['settings', single ? 'Кому' : 'Настройки'], ['blocks', 'Блоки'], ['style', 'Стиль']].map(([k, l]) => `<button type="button" data-etab="${k}" class="${e.tab === k ? 'on' : ''}">${l}</button>`).join('')}</div></div>
          <div id="mePanel" class="flex-1 min-h-0 overflow-y-auto thin-scroll px-4 pb-6"></div>
        </div>
        <div class="flex-1 min-w-0 min-h-0 flex flex-col bg-gray-100/70 dark:bg-gray-900/40">
          <div class="flex-shrink-0 h-12 px-4 flex items-center gap-3 text-xs text-gray-500">
            <span class="truncate"><b class="text-gray-700 dark:text-gray-200">${esc(e.subject || 'Тема письма')}</b>${e.previewText ? ` — ${esc(e.previewText)}` : ''}</span>
            <div class="ml-auto ml-seg" style="grid-template-columns:1fr 1fr"><button title="Как на компьютере" aria-label="Как на компьютере" type="button" data-device="desktop" class="${e.device === 'desktop' ? 'on' : ''} px-3"><i data-lucide="monitor" class="w-4 h-4 mx-auto"></i></button><button title="Как на телефоне" aria-label="Как на телефоне" type="button" data-device="mobile" class="${e.device === 'mobile' ? 'on' : ''} px-3"><i data-lucide="smartphone" class="w-4 h-4 mx-auto"></i></button></div>
          </div>
          <div class="flex-1 min-h-0 overflow-auto thin-scroll flex justify-center p-3 sm:p-6"><iframe id="mlPreview" title="Предпросмотр письма" sandbox="" class="h-full min-h-[560px] rounded-2xl bg-white shadow-xl border border-gray-200 dark:border-gray-800" style="width:${e.device === 'mobile' ? '390px' : '100%'};max-width:760px"></iframe></div>
        </div>
      </div></div>`;
    icons($('#mlApp'));
    renderPanel();
    preview();
  }

  let pvT = null;
  function preview(now) {
    clearTimeout(pvT);
    const go = () => { const f = $('#mlPreview'); if (f) f.srcdoc = H.build({ ...E().doc, previewText: E().previewText }, { mode: E().kind === 'single' ? 'preview-single' : 'preview-campaign', subject: E().subject, sample: 'Анна' }); };
    if (now) go(); else pvT = setTimeout(go, 160);
  }
  function touch(repaint) {
    const e = E();
    e.dirty = true;
    const s = $('#meSaved');
    if (s) s.textContent = `${e.kind === 'single' ? 'Одно письмо' : 'Рассылка'} · не сохранено`;
    preview();
    if (repaint) renderPanel();
  }

  // ----- панель настроек -----
  function senderOptions(e) {
    return S.senders.length
      ? S.senders.map((s) => `<option value="${s.id}" ${s.id === e.senderId ? 'selected' : ''} ${s.active ? '' : 'disabled'}>${esc(s.name)} — ${esc(s.email)}${s.active ? '' : ' (не подтверждён)'}</option>`).join('')
      : '<option value="">Нет отправителей — добавьте во вкладке «Отправители»</option>';
  }

  function renderPanel() {
    const e = E();
    const box = $('#mePanel');
    if (!box) return;
    $$('[data-etab]').forEach((b) => b.classList.toggle('on', b.dataset.etab === e.tab));
    if (e.tab === 'settings') box.innerHTML = panelSettings(e);
    if (e.tab === 'blocks') box.innerHTML = panelBlocks(e);
    if (e.tab === 'style') box.innerHTML = panelStyle(e);
    icons(box);
  }

  function panelSettings(e) {
    const single = e.kind === 'single';
    const reach = S.lists.filter((l) => e.listIds.includes(l.id)).reduce((a, l) => a + l.subscribers, 0);
    return `<div class="space-y-4 ml-in">
      ${single ? `<div><label class="ml-label">Кому</label>
        <div class="flex flex-wrap gap-1.5 p-2 rounded-xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 min-h-[44px]">${e.to.map((t, i) => `<span class="inline-flex items-center gap-1 h-7 pl-2.5 pr-1 rounded-lg bg-blue-500/10 text-blue-700 dark:text-blue-300 text-xs font-medium">${esc(t.name ? `${t.name} <${t.email}>` : t.email)}<button type="button" data-rm-to="${i}" class="w-5 h-5 rounded flex items-center justify-center hover:bg-blue-500/20" aria-label="Убрать"><i data-lucide="x" class="w-3 h-3"></i></button></span>`).join('')}
          <input id="meTo" class="flex-1 min-w-[160px] bg-transparent outline-none text-sm px-1" placeholder="${e.to.length ? 'ещё адрес…' : 'почта, Enter — добавить'}" list="meToList" autocomplete="off"></div>
        <datalist id="meToList">${(S.allContacts || []).slice(0, 500).map((c) => `<option value="${esc(c.email)}">${esc(`${c.firstName} ${c.lastName}`.trim())}</option>`).join('')}</datalist>
        <p class="mt-1.5 text-xs text-gray-400">До 50 адресов. Каждый получит отдельное письмо со своим именем.</p></div>`
        : `<div><label class="ml-label" for="meName">Название (видите только вы)</label><input id="meName" data-f="name" class="ml-input" maxlength="200" value="${esc(e.name)}" placeholder="Например: Акция декабря"></div>`}
      <div><label class="ml-label" for="meSubject">Тема письма</label><input id="meSubject" data-f="subject" class="ml-input" maxlength="250" value="${esc(e.subject)}" placeholder="${single ? 'Счёт за декабрь' : '−20% только для подписчиков'}"><p class="mt-1.5 text-xs text-gray-400">Можно вставить <code class="px-1 rounded bg-gray-100 dark:bg-gray-800">{имя}</code> в текст письма — подставится имя получателя.</p></div>
      <div><label class="ml-label" for="mePre">Текст после темы <span class="font-normal text-gray-400">· виден в списке писем</span></label><input id="mePre" data-f="previewText" class="ml-input" maxlength="200" value="${esc(e.previewText)}" placeholder="Коротко, зачем открыть письмо"></div>
      <div><label class="ml-label" for="meSender">От кого</label><select id="meSender" class="ml-input">${senderOptions(e)}</select></div>
      <div><label class="ml-label" for="meReply">Ответы получать на <span class="font-normal text-gray-400">· необязательно</span></label><input id="meReply" data-f="replyTo" type="email" class="ml-input" value="${esc(e.replyTo)}" placeholder="manager@company.ua"></div>
      ${single ? '' : `<div><label class="ml-label">Кому отправить</label><div class="space-y-1.5">${S.lists.map((l) => `<label class="flex items-center gap-2.5 p-2.5 rounded-xl border cursor-pointer text-sm ${e.listIds.includes(l.id) ? 'border-blue-400/60 bg-blue-500/5' : 'border-gray-200 dark:border-gray-800'}"><input type="checkbox" data-list-pick="${l.id}" ${e.listIds.includes(l.id) ? 'checked' : ''} class="w-4 h-4 accent-blue-600"><span class="flex-1 truncate">${esc(l.name)}</span><span class="text-xs text-gray-400 tabular-nums">${fmt(l.subscribers)}</span></label>`).join('') || '<p class="text-sm text-gray-500">Списков нет — загрузите контакты во вкладке «Контакты».</p>'}</div>
        <p class="mt-2 text-xs text-gray-500">Получат примерно <b class="text-gray-900 dark:text-white">${fmt(reach)}</b> ${plural(reach, 'человек', 'человека', 'человек')} (без отписавшихся и повторов).</p></div>`}
    </div>`;
  }

  // ----- блоки -----
  function panelBlocks(e) {
    const blocks = e.doc.blocks;
    const sel = blocks.find((b) => b.id === e.sel);
    return `<div class="space-y-4 ml-in">
      <div class="grid grid-cols-3 gap-1.5">${Object.entries(H.BLOCKS).map(([k, b]) => `<button type="button" data-add="${k}" class="flex flex-col items-center gap-1 py-2.5 rounded-xl border border-gray-200 dark:border-gray-800 hover:border-blue-400 hover:bg-blue-500/5 text-[11px] font-semibold text-gray-600 dark:text-gray-300" title="${esc(b.hint)}"><i data-lucide="${b.icon}" class="w-4 h-4 text-blue-500"></i>${b.label}</button>`).join('')}</div>
      <div><div class="ml-label">Письмо по порядку</div><div class="space-y-1">${blocks.map((b, i) => `
        <div class="ml-block flex items-center gap-1 pl-2.5 pr-1 h-10 rounded-xl border ${b.id === e.sel ? 'border-blue-500 bg-blue-500/5' : 'border-gray-200 dark:border-gray-800'}">
          <button type="button" data-pick="${b.id}" class="flex-1 min-w-0 flex items-center gap-2 text-left text-sm"><i data-lucide="${(H.BLOCKS[b.type] || {}).icon || 'square'}" class="w-4 h-4 text-gray-400 flex-none"></i><span class="truncate">${esc(blockTitle(b))}</span></button>
          <button type="button" data-mv="${i}:-1" class="w-7 h-7 rounded-lg flex items-center justify-center text-gray-400 hover:text-blue-500 disabled:opacity-25" ${i === 0 ? 'disabled' : ''} aria-label="Выше"><i data-lucide="chevron-up" class="w-4 h-4"></i></button>
          <button type="button" data-mv="${i}:1" class="w-7 h-7 rounded-lg flex items-center justify-center text-gray-400 hover:text-blue-500 disabled:opacity-25" ${i === blocks.length - 1 ? 'disabled' : ''} aria-label="Ниже"><i data-lucide="chevron-down" class="w-4 h-4"></i></button>
          <button type="button" data-dup="${i}" class="w-7 h-7 rounded-lg flex items-center justify-center text-gray-400 hover:text-blue-500" aria-label="Копия"><i data-lucide="copy" class="w-3.5 h-3.5"></i></button>
          <button type="button" data-rm="${i}" class="w-7 h-7 rounded-lg flex items-center justify-center text-gray-400 hover:text-rose-500" aria-label="Удалить"><i data-lucide="trash-2" class="w-3.5 h-3.5"></i></button>
        </div>`).join('') || '<p class="text-sm text-gray-500 py-4 text-center">Добавьте блоки кнопками выше</p>'}</div></div>
      ${sel ? `<div class="pt-4 border-t border-gray-200/80 dark:border-gray-800"><div class="flex items-center gap-2 mb-3"><i data-lucide="${H.BLOCKS[sel.type].icon}" class="w-4 h-4 text-blue-500"></i><b class="text-sm">${H.BLOCKS[sel.type].label}</b></div>${blockForm(sel)}</div>` : ''}
    </div>`;
  }
  function blockTitle(b) {
    const d = b.data || {};
    const t = d.text || d.title || d.url || '';
    return `${H.BLOCKS[b.type] ? H.BLOCKS[b.type].label : b.type}${t ? ` · ${String(t).replace(/\s+/g, ' ').slice(0, 40)}` : ''}`;
  }
  const seg = (k, v, opts) => `<div class="ml-seg" style="grid-template-columns:repeat(${opts.length},1fr)">${opts.map(([val, l]) => `<button type="button" data-seg="${k}" data-v="${val}" class="${String(v || opts[0][0]) === val ? 'on' : ''}">${l}</button>`).join('')}</div>`;
  const imgField = (k, v, label, path = '') => `<div><label class="ml-label">${label}</label><div class="flex gap-2"><label class="w-10 h-10 flex-none rounded-xl border border-dashed border-gray-300 dark:border-gray-700 overflow-hidden flex items-center justify-center text-gray-400 cursor-pointer hover:border-blue-400" title="Загрузить">${H.url(v) ? `<img src="${esc(v)}" class="w-full h-full object-cover" alt="">` : '<i data-lucide="upload" class="w-4 h-4"></i>'}<input type="file" accept="image/*" class="hidden" data-upload="${path}${k}"></label><input class="ml-input" data-bf="${path}${k}" value="${esc(v || '')}" placeholder="https://… или загрузите"></div></div>`;
  const ALIGN = [['left', 'Слева'], ['center', 'По центру'], ['right', 'Справа']];

  function blockForm(b) {
    const d = b.data || {};
    const T = (k, label, ph, max = 200) => `<div><label class="ml-label">${label}</label><input class="ml-input" data-bf="${k}" maxlength="${max}" value="${esc(d[k] || '')}" placeholder="${esc(ph || '')}"></div>`;
    const A = (k, label, ph) => `<div><label class="ml-label">${label}</label><textarea class="ml-input" data-bf="${k}" maxlength="5000" placeholder="${esc(ph || '')}">${esc(d[k] || '')}</textarea><p class="mt-1 text-[11px] text-gray-400">**жирный** · [текст](https://ссылка) · {имя} · пустая строка — новый абзац</p></div>`;
    switch (b.type) {
      case 'header': return `<div class="space-y-3">${T('title', 'Название', 'Chernov Agency')}${imgField('logo', d.logo, 'Логотип')}<div><label class="ml-label">Размер логотипа: ${Number(d.logoSize) || 48} px</label><input type="range" min="24" max="120" step="4" value="${Number(d.logoSize) || 48}" data-bf="logoSize" class="w-full accent-blue-600"></div><div><label class="ml-label">Выравнивание</label>${seg('align', d.align || 'center', [['left', 'Слева'], ['center', 'По центру']])}</div></div>`;
      case 'heading': return `<div class="space-y-3">${T('text', 'Текст', 'Заголовок письма', 200)}<div><label class="ml-label">Размер</label>${seg('size', d.size || 'l', [['l', 'Крупный'], ['m', 'Средний']])}</div><div><label class="ml-label">Выравнивание</label>${seg('align', d.align || 'left', ALIGN)}</div></div>`;
      case 'text': return `<div class="space-y-3">${A('text', 'Текст', 'Здравствуйте, {имя}!')}<div><label class="ml-label">Выравнивание</label>${seg('align', d.align || 'left', ALIGN)}</div></div>`;
      case 'button': return `<div class="space-y-3">${T('text', 'Надпись', 'Подробнее', 60)}${T('url', 'Ссылка', 'https://… или mailto:… или tel:…', 2000)}<div class="flex items-center gap-3"><label class="ml-label !mb-0">Цвет</label><input type="color" data-bf="color" value="${esc(d.color || E().doc.design.accent || '#2563eb')}" class="w-10 h-8 rounded-lg border border-gray-200 dark:border-gray-700 bg-transparent"><label class="ml-auto flex items-center gap-2 text-sm"><input type="checkbox" data-bfc="full" ${d.full ? 'checked' : ''} class="w-4 h-4 accent-blue-600">На всю ширину</label></div><div><label class="ml-label">Выравнивание</label>${seg('align', d.align || 'center', ALIGN)}</div></div>`;
      case 'image': return `<div class="space-y-3">${imgField('url', d.url, 'Картинка')}${T('link', 'Ссылка при нажатии', 'https://…', 2000)}${T('alt', 'Описание (если картинка не загрузится)', 'Новая коллекция', 120)}<div><label class="ml-label">Ширина</label>${seg('width', d.width || 'full', [['full', 'На всю ширину'], ['auto', 'Как есть']])}</div></div>`;
      case 'cards': {
        const items = d.items || [];
        return `<div class="space-y-3">${items.map((it, i) => `<div class="p-3 rounded-2xl border border-gray-200 dark:border-gray-800 space-y-2">
          <div class="flex items-center justify-between"><b class="text-xs text-gray-500">Карточка ${i + 1}</b><button type="button" data-card-rm="${i}" class="text-[11px] font-semibold text-gray-400 hover:text-rose-500">Удалить</button></div>
          ${imgField('image', it.image, 'Картинка', `items.${i}.`)}
          <input class="ml-input" data-bf="items.${i}.title" maxlength="80" value="${esc(it.title || '')}" placeholder="Название">
          <textarea class="ml-input" style="min-height:60px" data-bf="items.${i}.text" maxlength="300" placeholder="Описание">${esc(it.text || '')}</textarea>
          <div class="grid grid-cols-2 gap-2"><input class="ml-input" data-bf="items.${i}.price" maxlength="40" value="${esc(it.price || '')}" placeholder="Цена"><input class="ml-input" data-bf="items.${i}.button" maxlength="40" value="${esc(it.button || '')}" placeholder="Текст ссылки"></div>
          <input class="ml-input" data-bf="items.${i}.url" maxlength="2000" value="${esc(it.url || '')}" placeholder="Ссылка https://…">
        </div>`).join('')}${items.length < 8 ? '<button type="button" data-card-add class="w-full h-10 rounded-xl border border-dashed border-gray-300 dark:border-gray-700 text-sm font-semibold text-gray-500 hover:text-blue-600 hover:border-blue-400">+ Карточка</button>' : ''}</div>`;
      }
      case 'socials': {
        const items = d.items || [];
        return `<div class="space-y-2">${items.map((it, i) => `<div class="flex gap-2"><select class="ml-input !w-36" data-bf="items.${i}.kind">${Object.entries(H.SOCIAL).map(([k, l]) => `<option value="${k}" ${it.kind === k ? 'selected' : ''}>${l}</option>`).join('')}</select><input class="ml-input" data-bf="items.${i}.url" value="${esc(it.url || '')}" placeholder="https://…"><button type="button" data-card-rm="${i}" class="w-10 flex-none rounded-xl text-gray-400 hover:text-rose-500" aria-label="Удалить"><i data-lucide="x" class="w-4 h-4 mx-auto"></i></button></div>`).join('')}${items.length < 10 ? '<button type="button" data-card-add class="w-full h-10 rounded-xl border border-dashed border-gray-300 dark:border-gray-700 text-sm font-semibold text-gray-500 hover:text-blue-600 hover:border-blue-400">+ Ссылка</button>' : ''}</div>`;
      }
      case 'spacer': return `<div><label class="ml-label">Высота</label>${seg('size', d.size || 'm', [['s', 'Малый'], ['m', 'Средний'], ['l', 'Большой']])}</div>`;
      default: return '<p class="text-sm text-gray-500">У этого блока нет настроек.</p>';
    }
  }

  // ----- стиль -----
  function panelStyle(e) {
    const D = e.doc.design, F = e.doc.footer || {};
    const col = (k, l) => `<label class="flex items-center justify-between gap-3 p-2.5 rounded-xl border border-gray-200 dark:border-gray-800 text-sm">${l}<input type="color" data-df="${k}" value="${esc(D[k])}" class="w-10 h-8 rounded-lg bg-transparent"></label>`;
    return `<div class="space-y-4 ml-in">
      <div><div class="ml-label">Цвета</div><div class="grid grid-cols-2 gap-2">${col('accent', 'Акцент')}${col('bg', 'Фон')}${col('card', 'Письмо')}${col('text', 'Текст')}</div>
        <div class="mt-2 flex flex-wrap gap-1.5">${[['#2563eb', '#f1f3f6', '#ffffff', '#1f2937'], ['#111827', '#f5f5f4', '#ffffff', '#1c1917'], ['#059669', '#ecfdf5', '#ffffff', '#064e3b'], ['#e11d48', '#fff1f2', '#ffffff', '#1f2937'], ['#7c3aed', '#f5f3ff', '#ffffff', '#1e1b4b'], ['#ea580c', '#fff7ed', '#ffffff', '#1f2937']].map((p) => `<button type="button" data-palette="${p.join(',')}" class="h-8 px-2 rounded-lg border border-gray-200 dark:border-gray-800 flex items-center gap-1" aria-label="Палитра"><span class="w-4 h-4 rounded-full" style="background:${p[0]}"></span><span class="w-4 h-4 rounded-full border border-gray-200" style="background:${p[1]}"></span></button>`).join('')}</div></div>
      <div><div class="ml-label">Шрифт</div>${seg('font', D.font, [['sans', 'Современный'], ['serif', 'С засечками']]).replace(/data-seg="font"/g, 'data-dseg="font"')}</div>
      <div><label class="ml-label">Скругление углов: ${Number(D.radius)} px</label><input type="range" min="0" max="28" step="2" value="${Number(D.radius)}" data-df="radius" class="w-full accent-blue-600"></div>
      <div class="pt-4 border-t border-gray-200/80 dark:border-gray-800 space-y-3"><div class="ml-label !mb-0">Подвал письма</div>
        <input class="ml-input" data-ff="company" maxlength="120" value="${esc(F.company || '')}" placeholder="Название компании">
        <input class="ml-input" data-ff="address" maxlength="200" value="${esc(F.address || '')}" placeholder="Адрес или сайт (по желанию)">
        <textarea class="ml-input" style="min-height:70px" data-ff="note" maxlength="500" placeholder="Например: телефон для связи">${esc(F.note || '')}</textarea>
        ${e.kind === 'single' ? '' : '<p class="text-xs text-gray-400">Ссылка «Отписаться» добавляется в рассылки автоматически — это требование почтовых сервисов.</p>'}</div>
    </div>`;
  }

  // ----- события редактора -----
  function setPath(obj, path, val) {
    const parts = path.split('.');
    let o = obj;
    for (let i = 0; i < parts.length - 1; i++) { const k = /^\d+$/.test(parts[i]) ? Number(parts[i]) : parts[i]; o = o[k]; if (!o) return; }
    o[parts[parts.length - 1]] = val;
  }
  const selBlock = () => E() && E().doc.blocks.find((b) => b.id === E().sel);

  function addTo(raw) {
    const e = E();
    const parts = String(raw || '').split(/[\s,;]+/).map((x) => x.trim().replace(/^<|>$/g, '')).filter(Boolean);
    let added = 0;
    parts.forEach((p) => {
      const email = p.toLowerCase();
      if (!/^[^\s@<>"]+@[^\s@<>"]+\.[a-z]{2,}$/i.test(email) || e.to.some((t) => t.email === email) || e.to.length >= 50) return;
      const c = (S.allContacts || []).find((x) => x.email === email);
      e.to.push({ email, name: c ? `${c.firstName} ${c.lastName}`.trim() : '' });
      added++;
    });
    if (parts.length && !added) toast('Проверьте адрес почты');
    return added;
  }

  document.addEventListener('click', async (ev) => {
    const e = E();
    if (!e) return;
    const t = ev.target;
    if (t.closest('#meBack')) {
      if (e.dirty && !(await modal({ title: 'Выйти без сохранения?', body: '<p class="text-sm text-gray-500">Изменения в письме пропадут.</p>', actions: [{ label: 'Остаться', value: '' }, { label: 'Сохранить и выйти', kind: 'ghost', value: 'save' }, { label: 'Выйти', kind: 'danger', value: 'y' }] }).then(async (v) => { if (v === 'save') { await saveDraft(); return 'y'; } return v; }))) return;
      closeEditor(); return;
    }
    const tab = t.closest('[data-etab]');
    if (tab) { e.tab = tab.dataset.etab; renderPanel(); return; }
    const dev = t.closest('[data-device]');
    if (dev) { e.device = dev.dataset.device; $$('[data-device]').forEach((b) => b.classList.toggle('on', b.dataset.device === e.device)); $('#mlPreview').style.width = e.device === 'mobile' ? '390px' : '100%'; return; }
    const add = t.closest('[data-add]');
    if (add) {
      const type = add.dataset.add;
      const b = { id: uidShort(), type, data: type === 'cards' ? { items: [{ title: '' }, { title: '' }] } : type === 'socials' ? { items: [{ kind: 'instagram', url: '' }] } : type === 'button' ? { text: 'Подробнее', align: 'center' } : {} };
      const i = e.sel ? e.doc.blocks.findIndex((x) => x.id === e.sel) + 1 : e.doc.blocks.length;
      e.doc.blocks.splice(i, 0, b);
      e.sel = b.id;
      touch(true); return;
    }
    const pick = t.closest('[data-pick]');
    if (pick) { e.sel = e.sel === pick.dataset.pick ? null : pick.dataset.pick; renderPanel(); return; }
    const mv = t.closest('[data-mv]');
    if (mv) { const [i, d] = mv.dataset.mv.split(':').map(Number); const a = e.doc.blocks; if (a[i + d]) { [a[i], a[i + d]] = [a[i + d], a[i]]; touch(true); } return; }
    const dup = t.closest('[data-dup]');
    if (dup) { const i = Number(dup.dataset.dup); const c = JSON.parse(JSON.stringify(e.doc.blocks[i])); c.id = uidShort(); e.doc.blocks.splice(i + 1, 0, c); e.sel = c.id; touch(true); return; }
    const rm = t.closest('[data-rm]');
    if (rm) { const [b] = e.doc.blocks.splice(Number(rm.dataset.rm), 1); if (b && b.id === e.sel) e.sel = null; touch(true); return; }
    const sg = t.closest('[data-seg]');
    if (sg && selBlock()) { selBlock().data[sg.dataset.seg] = sg.dataset.v; touch(true); return; }
    const dsg = t.closest('[data-dseg]');
    if (dsg) { e.doc.design[dsg.dataset.dseg] = dsg.dataset.v; touch(true); return; }
    const pal = t.closest('[data-palette]');
    if (pal) { const [accent, bg, card, text] = pal.dataset.palette.split(','); Object.assign(e.doc.design, { accent, bg, card, text }); touch(true); return; }
    if (t.closest('[data-card-add]') && selBlock()) { const b = selBlock(); b.data.items = b.data.items || []; b.data.items.push(b.type === 'socials' ? { kind: 'instagram', url: '' } : { title: '' }); touch(true); return; }
    const crm = t.closest('[data-card-rm]');
    if (crm && selBlock()) { selBlock().data.items.splice(Number(crm.dataset.cardRm), 1); touch(true); return; }
    const rmTo = t.closest('[data-rm-to]');
    if (rmTo) { e.to.splice(Number(rmTo.dataset.rmTo), 1); touch(true); return; }
    if (t.closest('#meSave')) { await saveDraft(true); return; }
    if (t.closest('#meTest')) { await sendTest(); return; }
    if (t.closest('#meSchedule')) { await scheduleCampaign(); return; }
    if (t.closest('#meSend')) { await (e.kind === 'single' ? sendSingle() : sendCampaign()); }
  });

  document.addEventListener('input', (ev) => {
    const e = E();
    if (!e) return;
    const t = ev.target;
    if (t.dataset.f) { e[t.dataset.f] = t.value; touch(); if (t.dataset.f === 'subject' || t.dataset.f === 'previewText') { const h = $('#mlApp .h-12 span'); if (h) h.innerHTML = `<b class="text-gray-700 dark:text-gray-200">${esc(e.subject || 'Тема письма')}</b>${e.previewText ? ` — ${esc(e.previewText)}` : ''}`; const top = $('#mlApp .h-14 b'); if (top) top.textContent = e.subject || (e.kind === 'single' ? 'Новое письмо' : 'Новая рассылка'); } return; }
    if (t.dataset.bf && selBlock()) {
      const v = t.dataset.bf === 'logoSize' ? Number(t.value) : t.value;
      setPath(selBlock().data, t.dataset.bf, v);
      touch();
      if (t.type === 'range') { const l = t.parentNode.querySelector('.ml-label'); if (l) l.textContent = `Размер логотипа: ${v} px`; }
      return;
    }
    if (t.dataset.df) { e.doc.design[t.dataset.df] = t.dataset.df === 'radius' ? Number(t.value) : t.value; touch(); if (t.type === 'range') { const l = t.parentNode.querySelector('.ml-label'); if (l) l.textContent = `Скругление углов: ${t.value} px`; } return; }
    if (t.dataset.ff) { e.doc.footer = e.doc.footer || {}; e.doc.footer[t.dataset.ff] = t.value; touch(); }
  });

  document.addEventListener('change', async (ev) => {
    const e = E();
    if (!e) return;
    const t = ev.target;
    if (t.id === 'meSender') { e.senderId = Number(t.value) || null; touch(); return; }
    if (t.dataset.listPick) { const id = Number(t.dataset.listPick); e.listIds = t.checked ? [...new Set([...e.listIds, id])] : e.listIds.filter((x) => x !== id); touch(true); return; }
    if (t.dataset.bfc && selBlock()) { selBlock().data[t.dataset.bfc] = t.checked; touch(); return; }
    if (t.dataset.bf && t.tagName === 'SELECT' && selBlock()) { setPath(selBlock().data, t.dataset.bf, t.value); touch(); return; }
    if (t.dataset.upload && t.files && t.files[0] && selBlock()) {
      const f = t.files[0];
      if (!/^image\//.test(f.type)) { toast('Выберите картинку'); return; }
      toast('Загружаем картинку…');
      try {
        const up = await BlockoBilling.uploadImage(f, { kind: 'personal' });
        const u = H.url(up && up.url);
        if (!u) throw new Error('Не удалось загрузить');
        setPath(selBlock().data, t.dataset.upload, u);
        touch(true); toast('Картинка загружена');
      } catch (er) { if (!er || !er.handled) toast(errText(er, 'Не удалось загрузить картинку')); }
    }
  });

  document.addEventListener('keydown', async (ev) => {
    const e = E();
    if (!e) return;
    if (ev.target.id === 'meTo' && (ev.key === 'Enter' || ev.key === ',' || ev.key === ';')) {
      ev.preventDefault();
      if (addTo(ev.target.value)) { ev.target.value = ''; touch(true); setTimeout(() => { const i = $('#meTo'); if (i) i.focus(); }, 0); }
    }
    if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 's') { ev.preventDefault(); await saveDraft(true); }
  });
  document.addEventListener('focusout', (ev) => {
    if (E() && ev.target.id === 'meTo' && ev.target.value.trim()) { if (addTo(ev.target.value)) { ev.target.value = ''; touch(true); } }
  });
  document.addEventListener('focusin', (ev) => {
    if (E() && ev.target.id === 'meTo' && !S.allContacts) {
      S.allContacts = [];
      api('mailContacts', { limit: 1000 }).then((r) => { S.allContacts = r.contacts.filter((c) => !c.unsubscribed); const dl = $('#meToList'); if (dl) dl.innerHTML = S.allContacts.slice(0, 500).map((c) => `<option value="${esc(c.email)}">${esc(`${c.firstName} ${c.lastName}`.trim())}</option>`).join(''); }).catch(() => {});
    }
  });

  // ----- сохранение и отправка -----
  function draftData(e) {
    return { kind: e.kind, name: e.name, subject: e.subject, previewText: e.previewText, senderId: e.senderId, replyTo: e.replyTo, listIds: e.listIds, to: e.to, doc: e.doc, brevoId: e.brevoId || null, updatedAt: Date.now() };
  }
  async function saveDraft(loud) {
    const e = E();
    try {
      const data = draftData(e);
      if (JSON.stringify(data).length > 900000) throw new Error('Письмо слишком большое для черновика — уменьшите текст или число блоков.');
      if (e.id) await draftsRef().doc(e.id).set(data);
      else e.id = (await draftsRef().add(data)).id;
      e.dirty = false;
      const i = S.drafts.findIndex((d) => d.id === e.id);
      if (i >= 0) S.drafts[i] = { id: e.id, ...data }; else S.drafts.unshift({ id: e.id, ...data });
      const s = $('#meSaved'); if (s) s.textContent = `${e.kind === 'single' ? 'Одно письмо' : 'Рассылка'} · сохранено`;
      if (loud) toast('Черновик сохранён');
      return true;
    } catch (er) { toast(errText(er, 'Не удалось сохранить')); return false; }
  }

  function checkCommon(e) {
    if (!e.subject.trim()) { e.tab = 'settings'; renderPanel(); toast('Напишите тему письма'); return false; }
    if (!e.senderId) { e.tab = 'settings'; renderPanel(); toast('Выберите отправителя — или добавьте его во вкладке «Отправители»'); return false; }
    if (!e.doc.blocks.length) { e.tab = 'blocks'; renderPanel(); toast('Добавьте в письмо хотя бы один блок'); return false; }
    return true;
  }
  const html = (mode) => H.build({ ...E().doc, previewText: E().previewText }, { mode, subject: E().subject });

  async function sendTest() {
    const e = E();
    if (!checkCommon(e)) return;
    const me = (S.user && S.user.email) || '';
    const v = await modal({ title: 'Тестовое письмо', body: `<label class="ml-label" for="mtE">Куда отправить</label><input id="mtE" type="email" class="ml-input" value="${esc(me)}"><p class="mt-2 text-xs text-gray-400">Вместо {имя} подставится «Тест». Тестовое письмо расходует 1 письмо из дневного лимита Brevo.</p>`, actions: [{ label: 'Отмена', value: '' }, { label: 'Отправить тест', kind: 'primary', value: 'ok' }],
      onMount: (el) => { el.collect = () => $('#mtE', el).value.trim(); } });
    if (!v) return;
    try {
      await api('mailSendOne', { test: true, subject: `[Тест] ${e.subject}`, sender: { id: e.senderId }, replyTo: e.replyTo, to: [{ email: v, name: 'Тест' }], html: html('single') });
      toast(`Тест отправлен на ${v}`);
    } catch (er) { toast(errText(er, 'Не удалось отправить тест')); }
  }

  async function sendSingle() {
    const e = E();
    const pending = $('#meTo') && $('#meTo').value.trim();
    if (pending && addTo(pending)) { $('#meTo').value = ''; renderPanel(); }
    if (!e.to.length) { e.tab = 'settings'; renderPanel(); toast('Укажите, кому отправить'); return; }
    if (!checkCommon(e)) return;
    if (!(await modal({ title: 'Отправить письмо?', body: `<p class="text-sm text-gray-500">«${esc(e.subject)}» уйдёт ${e.to.length === 1 ? `на ${esc(e.to[0].email)}` : `${e.to.length} получателям, каждому отдельно`}.</p>`, actions: [{ label: 'Отмена', value: '' }, { label: 'Отправить', kind: 'primary', value: 'y' }] }))) return;
    try {
      const r = await api('mailSendOne', { subject: e.subject, sender: { id: e.senderId }, replyTo: e.replyTo, to: e.to, html: html('single') });
      if (e.id) await draftsRef().doc(e.id).delete().catch(() => {});
      S.drafts = S.drafts.filter((d) => d.id !== e.id);
      S.editor = null; S.view = 'overview';
      render();
      toast(`Отправлено: ${r.sent} ${plural(r.sent, 'письмо', 'письма', 'писем')}`);
      loadAll(false).then(() => !S.editor && render()).catch(() => {});
    } catch (er) { toast(errText(er, 'Не удалось отправить')); }
  }

  async function launch(scheduledAt) {
    const e = E();
    const reach = S.lists.filter((l) => e.listIds.includes(l.id)).reduce((a, l) => a + l.subscribers, 0);
    const r = await api('mailCampaignSend', { brevoId: e.brevoId, name: e.name || e.subject, subject: e.subject, previewText: e.previewText, replyTo: e.replyTo, sender: { id: e.senderId }, listIds: e.listIds, html: html('campaign'), scheduledAt: scheduledAt || null });
    e.brevoId = r.id;
    if (e.id) await draftsRef().doc(e.id).delete().catch(() => {});
    S.drafts = S.drafts.filter((d) => d.id !== e.id);
    S.editor = null; S.view = 'campaigns';
    await loadAll(false).catch(() => {});
    render();
    toast(scheduledAt ? `Рассылка запланирована на ${new Date(scheduledAt).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' })}` : `Рассылка запущена: примерно ${fmt(reach)} получателей`);
  }

  function checkCampaign(e) {
    if (!checkCommon(e)) return false;
    if (!e.listIds.length) { e.tab = 'settings'; renderPanel(); toast('Выберите хотя бы один список получателей'); return false; }
    return true;
  }

  async function sendCampaign() {
    const e = E();
    if (!checkCampaign(e)) return;
    const reach = S.lists.filter((l) => e.listIds.includes(l.id)).reduce((a, l) => a + l.subscribers, 0);
    const credits = S.status.account && S.status.account.creditsType === 'sendLimit' ? S.status.account.credits : null;
    const warn = credits != null && reach > credits ? `<p class="mt-3 p-3 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 text-sm">Сегодня Brevo может отправить ещё ${fmt(credits)} писем, а получателей ${fmt(reach)}. Остальные письма Brevo не отправит — запланируйте на завтра или повысьте тариф Brevo.</p>` : '';
    if (!(await modal({ title: 'Запустить рассылку?', body: `<p class="text-sm text-gray-500">«${esc(e.subject)}» получат примерно <b class="text-gray-900 dark:text-white">${fmt(reach)}</b> ${plural(reach, 'человек', 'человека', 'человек')} из ${e.listIds.length} ${plural(e.listIds.length, 'списка', 'списков', 'списков')}. Отменить после запуска нельзя.</p>${warn}`, actions: [{ label: 'Отмена', value: '' }, { label: 'Запустить', kind: 'primary', value: 'y' }] }))) return;
    try { await launch(null); } catch (er) { toast(errText(er, 'Не удалось запустить рассылку')); }
  }

  async function scheduleCampaign() {
    const e = E();
    if (!checkCampaign(e)) return;
    const d = new Date(Date.now() + 864e5); d.setHours(10, 0, 0, 0);
    const local = new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 16);
    const v = await modal({ title: 'Запланировать рассылку', body: `<label class="ml-label" for="mdT">Когда отправить</label><input id="mdT" type="datetime-local" class="ml-input" value="${local}"><p class="mt-2 text-xs text-gray-400">По вашему времени. Лучше всего письма открывают утром в будни.</p>`, actions: [{ label: 'Отмена', value: '' }, { label: 'Запланировать', kind: 'primary', value: 'ok' }],
      onMount: (el) => {
        el.validate = () => { const t = new Date($('#mdT', el).value).getTime(); if (!t || t < Date.now() + 2 * 60000) { toast('Выберите время в будущем'); return false; } return true; };
        el.collect = () => new Date($('#mdT', el).value).toISOString();
      } });
    if (!v) return;
    try { await launch(v); } catch (er) { toast(errText(er, 'Не удалось запланировать')); }
  }

  // ---------- старт ----------
  window.Mail = { refresh };
  renderChannels();
  auth.onAuthStateChanged(async (user) => {
    if (!user) { location.href = 'index.html'; return; }
    S.user = user;
    // пока ждём Brevo — скелетон разделов и списка, а не экран загрузки
    if (S.channel === 'email') renderSkeleton();
    document.getElementById('globalLoader').classList.add('is-done');
    try { await loadAll(false); }
    catch (e) { S.status = { connected: false }; toast(errText(e, 'Не удалось связаться с сервером')); }
    render();
  });
  // Esc в редакторе — «назад» к списку (с вопросом о несохранённом), а не закрытие всей панели
  window.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Escape' || !S.editor || document.querySelector('[role="dialog"]')) return;
    ev.preventDefault();
    const b = $('#meBack');
    if (b) b.click();
  }, true);
  window.addEventListener('beforeunload', (ev) => { if (S.editor && S.editor.dirty) { ev.preventDefault(); ev.returnValue = ''; } });
})();
