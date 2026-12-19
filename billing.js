// ==========================================
// BLOCKO — тарифы на сайте: шкалы мест и хранилища, уведомление о лимите,
// загрузка файлов через сервер (с учётом хранилища команды).
// Требует api.js (BlockoAPI) и Firebase. Страница тарифа — billing.html.
// ==========================================
(function (global) {
  'use strict';

  const MB = 1024 * 1024;
  const GB = 1024 * MB;
  const DAY = 864e5;
  const CACHE_MS = 60 * 1000;
  const PRICES = {
    freeEditors: 2, freeStorage: 10 * MB, teamStorage: 1 * GB, seatUsd: 4, trialDays: 30, trialMaxEditors: 10, graceDays: 7,
    packs: { plus10: { gb: 10, usd: 2 }, plus100: { gb: 100, usd: 5 }, video20: { hours: 20, usd: 3, max: 10 } },
    promo: { seatYearUsd: 29, seatUah: 1310, seats: 10, maxSeats: 200, priceUsd: 290, priceUah: 13100, limit: 100, reservedFloor: 22, endsAt: Date.parse('2027-01-01T00:00:00+02:00') },
    annualSeatUsd: 40,
  };
  const PAY = global.BLOCKO_PAY || {};

  /** Эквивалент в гривнах для подписи: «≈ 13 100 ₴» (округление до 10 ₴) */
  function uah(usd) {
    const rate = Number(PAY.usdRate) || 45;
    return `≈ ${(Math.round((usd * rate) / 10) * 10).toLocaleString('ru-RU')} ₴`;
  }
  const fmtUah = (n) => `${Number(n).toLocaleString('ru-RU')} ₴`;

  /** Ссылка на банку monobank с суммой и комментарием (код оплаты) */
  function jarLink(base, amountUah, comment) {
    if (!base) return '';
    const u = new URL(base);
    if (amountUah) u.searchParams.set('a', String(amountUah));
    if (comment) u.searchParams.set('t', comment);
    return u.toString();
  }

  /** Обратный отсчёт: el получает дни/часы/минуты/секунды в [data-t=d|h|m|s]; onEnd — когда время вышло */
  function countdown(root, endsAt, onEnd) {
    if (!root) return () => {};
    const pad = (n) => String(n).padStart(2, '0');
    let timer = null;
    const tick = () => {
      const left = Math.max(0, endsAt - Date.now());
      const d = Math.floor(left / DAY); const h = Math.floor(left / 36e5) % 24; const m = Math.floor(left / 6e4) % 60; const sec = Math.floor(left / 1e3) % 60;
      const set = (k, v) => { const el = root.querySelector(`[data-t="${k}"]`); if (el && el.textContent !== v) el.textContent = v; };
      set('d', String(d)); set('h', pad(h)); set('m', pad(m)); set('s', pad(sec));
      if (!left) { clearInterval(timer); if (onEnd) onEnd(); }
    };
    tick();
    timer = setInterval(tick, 1000);
    return () => clearInterval(timer);
  }

  const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"'`]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;', '`': '&#96;' }[c]));

  function fmtBytes(n) {
    n = Math.max(0, Number(n) || 0);
    if (n >= GB) return `${(n / GB).toFixed(n >= 10 * GB ? 0 : 1).replace('.', ',')} ГБ`;
    if (n >= MB) return `${(n / MB).toFixed(n >= 10 * MB ? 0 : 1).replace('.', ',')} МБ`;
    if (n >= 1024) return `${Math.round(n / 1024)} КБ`;
    return `${n} Б`;
  }
  const pct = (used, limit) => (limit > 0 ? Math.min(100, Math.round((used / limit) * 100)) : 0);
  const level = (used, limit) => (used > limit ? 'over' : used >= limit * 0.8 ? 'warn' : 'ok');
  const plural = (n, one, few, many) => {
    const a = Math.abs(n) % 100; const b = a % 10;
    if (a > 10 && a < 20) return many;
    if (b > 1 && b < 5) return few;
    if (b === 1) return one;
    return many;
  };
  const daysLeft = (ts) => Math.max(0, Math.ceil((Number(ts) - Date.now()) / DAY));
  const fmtDate = (ts) => new Date(ts).toLocaleDateString('ru-RU', { day: 'numeric', month: 'long' });

  /** Шкала: { label, used, limit, text, icon } → HTML */
  function meter({ label, used, limit, text, icon }) {
    const lv = level(used, limit);
    const w = used > 0 ? Math.max(3, pct(used, limit)) : 0;
    return `<div class="bl-meter" data-level="${lv}">
      <div class="bl-meter-head"><span class="bl-meter-label">${icon ? `<i data-lucide="${icon}"></i>` : ''}${escHtml(label)}</span><span class="bl-meter-value">${escHtml(text)}</span></div>
      <div class="bl-meter-track" role="progressbar" aria-label="${escHtml(label)}" aria-valuemin="0" aria-valuemax="100" aria-valuenow="${pct(used, limit)}"><i style="width:${w}%"></i></div>
    </div>`;
  }
  const editorsMeter = (b) => meter({ label: 'Редакторы', icon: 'users', used: b.editorsUsed, limit: b.editorsLimit, text: `${b.editorsUsed} из ${b.editorsLimit}` });
  const storageMeter = (b) => meter({ label: 'Хранилище', icon: 'hard-drive', used: b.storageUsed, limit: b.storageLimit, text: `${fmtBytes(b.storageUsed)} из ${fmtBytes(b.storageLimit)}` });

  // ---------- данные ----------
  let cache = null;
  let inflight = null;
  async function get({ force = false, details = false } = {}) {
    if (!force && !details && cache && Date.now() - cache.at < CACHE_MS) return cache.data;
    if (!force && !details && inflight) return inflight;
    inflight = global.BlockoAPI.call('getBilling', { force, details })
      .then((data) => { cache = { at: Date.now(), data }; return data; })
      .finally(() => { inflight = null; });
    return inflight;
  }
  function invalidate() { cache = null; }

  /** Статус тарифа владельца доски (для участников: «только чтение») — читаем из базы напрямую */
  async function ownerStatus(ownerUid) {
    if (!ownerUid || !global.firebase || !firebase.firestore) return null;
    try {
      const snap = await firebase.firestore().collection('billing').doc(ownerUid).get();
      return snap.exists ? snap.data() : null;
    } catch (e) { return null; }
  }

  // ---------- уведомление о лимите ----------
  const DISMISS_KEY = 'blocko_limit_dismissed';
  function dismissedFor(status) {
    try {
      const v = JSON.parse(localStorage.getItem(DISMISS_KEY) || 'null');
      return v && v.status === status && v.day === new Date().toDateString();
    } catch (e) { return false; }
  }
  function rememberDismiss(status) {
    try { localStorage.setItem(DISMISS_KEY, JSON.stringify({ status, day: new Date().toDateString() })); } catch (e) { /* приватный режим */ }
  }

  function copyFor(b, reason) {
    if (reason === 'storage_full') {
      return { tone: 'over', icon: 'hard-drive', title: 'Хранилище команды заполнено', text: 'Файл не загружен. Освободите место или увеличьте лимит хранилища.' };
    }
    if (reason === 'seat_limit') {
      return { tone: 'over', icon: 'users', title: 'Свободных мест редактора нет', text: `Бесплатно — ${b.freeEditors} редактора. Сделайте участника зрителем или увеличьте лимит.` };
    }
    if (b.status === 'readonly') {
      return { tone: 'over', icon: 'lock', title: 'Доски только для чтения', text: 'Лимит команды превышен больше 7 дней. Уберите лишних редакторов, освободите место или увеличьте лимит — всё сразу заработает.' };
    }
    if (b.status === 'over') {
      const what = b.overReason === 'storage' ? 'хранилища' : b.overReason === 'editors' ? 'редакторов' : 'редакторов и хранилища';
      const tail = b.enforce && b.graceEndsAt
        ? ` Через ${daysLeft(b.graceEndsAt)} ${plural(daysLeft(b.graceEndsAt), 'день', 'дня', 'дней')} доски станут только для чтения.`
        : ' Пока это только предупреждение: ничего не блокируется.';
      return { tone: 'over', icon: 'alert-triangle', title: `Превышен лимит ${what}`, text: `Ваша команда вышла за бесплатный тариф.${tail}` };
    }
    const seatsFull = b.editorsUsed >= b.editorsLimit;
    return {
      tone: 'warn', icon: 'gauge',
      title: seatsFull ? 'Все места редактора заняты' : 'Хранилище почти заполнено',
      text: seatsFull ? 'Следующий редактор потребует увеличения лимита. Зрители — бесплатно и без ограничений.' : 'Скоро загрузка файлов остановится. Посмотрите, что занимает место, или увеличьте лимит.',
    };
  }

  function notify(b, { reason = null, force = false } = {}) {
    if (!b) return;
    const status = reason || b.status;
    if (!reason && !(status === 'warning' || status === 'over' || status === 'readonly')) return;
    if (!force && !reason && dismissedFor(status)) return;
    const c = copyFor(b, reason);
    let el = document.getElementById('blLimitCard');
    if (el) el.remove();
    el = document.createElement('div');
    el.id = 'blLimitCard';
    el.className = `bl-limit-card is-${c.tone}`;
    el.setAttribute('role', 'alertdialog');
    el.setAttribute('aria-labelledby', 'blLimitTitle');
    el.innerHTML = `
      <div class="bl-limit-top">
        <span class="bl-limit-icon"><i data-lucide="${c.icon}"></i></span>
        <div class="bl-limit-text"><b id="blLimitTitle">${escHtml(c.title)}</b><p>${escHtml(c.text)}</p></div>
        <button type="button" class="bl-limit-close" aria-label="Закрыть"><i data-lucide="x"></i></button>
      </div>
      <div class="bl-limit-meters">${editorsMeter(b)}${storageMeter(b)}</div>
      <div class="bl-limit-actions">
        <button type="button" class="bl-limit-later">Позже</button>
        <a class="bl-limit-more" href="billing.html">Подробнее <i data-lucide="arrow-right"></i></a>
      </div>`;
    document.body.appendChild(el);
    const close = () => { rememberDismiss(status); el.classList.remove('is-in'); setTimeout(() => el.remove(), 250); };
    el.querySelector('.bl-limit-close').onclick = close;
    el.querySelector('.bl-limit-later').onclick = close;
    if (global.lucide) lucide.createIcons({ root: el });
    requestAnimationFrame(() => el.classList.add('is-in'));
  }

  // ---------- продление тарифа («автооплата» без списаний) ----------
  // За 3 дня до конца оплаченного периода (и неделю после) владелец видит окно со счётом на продление:
  // те же места и срок, банка monobank с суммой и кодом. «Пропустить» прячет окно до завтра,
  // «Я оплатил» открывает форму на странице тарифа. Деньги сами не списываются.
  const RENEW_KEY = 'blocko_renew_skip';
  function renewSkipped(endsAt) {
    try { const v = JSON.parse(localStorage.getItem(RENEW_KEY) || 'null'); return !!v && v.endsAt === endsAt && v.day === new Date().toDateString(); } catch (e) { return false; }
  }
  function skipRenew(endsAt) {
    try { localStorage.setItem(RENEW_KEY, JSON.stringify({ endsAt, day: new Date().toDateString() })); } catch (e) { /* приватный режим */ }
  }
  /** По данным тарифа: пора ли спрашивать сервер о продлении (без лишних запросов) */
  function renewWindow(b) {
    const end = b && (b.plan === 'team' ? Number(b.paidUntil) : b.plan === 'trial' ? Number(b.trialEndsAt) : 0);
    const now = Date.now();
    return end > 0 && now >= end - 3 * DAY && now < end + 7 * DAY;
  }
  const monthsWord = (n) => `${n} ${plural(n, 'месяц', 'месяца', 'месяцев')}`;
  function renewTexts(r) {
    const trial = r.kind === 'trial';
    const d = r.daysLeft;
    const when = d <= 0 ? 'сегодня' : d === 1 ? 'завтра' : `через ${d} ${plural(d, 'день', 'дня', 'дней')}`;
    const title = r.expired
      ? (trial ? `Пробный месяц закончился ${fmtDate(r.endsAt)}` : `Тариф «Команда» закончился ${fmtDate(r.endsAt)}`)
      : (trial ? `Пробный месяц заканчивается ${when}` : `Тариф «Команда» заканчивается ${when}`);
    const lead = r.expired
      ? 'Проекты сейчас на бесплатном тарифе. Оплатите счёт, и всё вернётся: данные на месте.'
      : trial
        ? 'Чтобы команда работала дальше, оплатите «Команду». Счёт уже готов по числу ваших редакторов.'
        : 'Продлите сейчас, и команда продолжит работать без перерыва. Счёт уже готов: те же места и срок.';
    const tone = r.expired || d <= 0 ? 'over' : d === 1 ? 'warn' : 'info';
    return { title, lead, tone };
  }
  function renewTariffLine(inv) {
    const seats = `${inv.seats} ${plural(inv.seats, 'платное место', 'платных места', 'платных мест')} + 2 бесплатных`;
    const p = inv.packs || {};
    const extra = [p.plus10 ? `+${p.plus10 * 10} ГБ` : '', p.plus100 ? `+${p.plus100 * 100} ГБ` : '', p.video20 ? `+${p.video20 * 20} ч видео` : ''].filter(Boolean).join(', ');
    return `Команда · ${seats}${extra ? ` · ${extra}` : ''} · ${monthsWord(inv.months)}`;
  }
  function renewModal(r, opts = {}) {
    const preview = opts.preview === true;
    const inv = r.invoice;
    const t = renewTexts(r);
    const link = preview ? '#' : jarLink(PAY.tariffJar || r.jar, inv.uah, `${inv.code} Blocko`);
    const card = PAY.tariffCard || '';
    let qr = '';
    try { if (!preview && global.qrcode && link) { const q = global.qrcode(0, 'M'); q.addData(link); q.make(); qr = q.createDataURL(3, 6); } } catch (e) { qr = ''; }
    const toneCls = t.tone === 'over' ? 'bg-red-50 text-red-600 dark:bg-red-500/15 dark:text-red-300' : t.tone === 'warn' ? 'bg-amber-50 text-amber-600 dark:bg-amber-500/15 dark:text-amber-300' : 'bg-blue-50 text-blue-600 dark:bg-blue-500/15 dark:text-blue-300';
    const copy = (v, label) => `<button type="button" data-renew-copy="${escHtml(v)}" class="ml-2 h-8 w-8 inline-flex items-center justify-center rounded-lg text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 dark:hover:text-gray-200" title="Копировать ${escHtml(label)}" aria-label="Копировать ${escHtml(label)}"><i data-lucide="copy" class="w-4 h-4"></i></button>`;
    const row = (k, v, extra = '') => `<div class="flex items-center justify-between gap-3 py-2 border-b border-gray-100 dark:border-gray-800 last:border-0"><dt class="text-xs text-gray-500 dark:text-gray-400 shrink-0">${k}</dt><dd class="text-sm font-medium text-right flex items-center justify-end min-w-0">${v}${extra}</dd></div>`;
    const prev = document.getElementById('blRenew');
    if (prev) prev.remove();
    const el = document.createElement('div');
    el.id = 'blRenew';
    el.className = 'fixed inset-0 z-[90] flex items-end sm:items-center justify-center p-0 sm:p-4 bg-gray-950/50 backdrop-blur-sm';
    el.setAttribute('role', 'dialog');
    el.setAttribute('aria-modal', 'true');
    el.setAttribute('aria-labelledby', 'blRenewTitle');
    el.innerHTML = `
      <div class="w-full sm:max-w-md max-h-[92dvh] overflow-y-auto bg-white dark:bg-gray-900 text-gray-900 dark:text-gray-100 rounded-t-3xl sm:rounded-3xl shadow-2xl border border-gray-200 dark:border-gray-800 p-5 sm:p-6">
        ${preview ? '<p class="mb-3 rounded-xl bg-violet-50 dark:bg-violet-500/15 text-violet-700 dark:text-violet-300 text-xs font-semibold px-3 py-2 text-center">Предпросмотр: так окно выглядит за 3 дня до конца тарифа. Счёт не создан, оплата отключена.</p>' : ''}
        <div class="flex items-start gap-3">
          <span class="w-11 h-11 rounded-2xl flex items-center justify-center shrink-0 ${toneCls}"><i data-lucide="${t.tone === 'over' ? 'alarm-clock' : 'calendar-clock'}" class="w-5 h-5"></i></span>
          <div class="min-w-0 flex-1"><h3 id="blRenewTitle" class="text-lg font-extrabold tracking-tight leading-snug">${escHtml(t.title)}</h3><p class="mt-1 text-sm text-gray-500 dark:text-gray-400">${escHtml(t.lead)}</p></div>
          <button type="button" data-renew-skip class="w-9 h-9 -mr-1 -mt-1 rounded-xl text-gray-400 hover:text-gray-700 hover:bg-gray-100 dark:hover:bg-gray-800 flex items-center justify-center shrink-0" aria-label="Пропустить"><i data-lucide="x" class="w-5 h-5"></i></button>
        </div>
        <div class="mt-4 rounded-2xl border border-gray-200 dark:border-gray-800 p-4">
          <div class="flex items-start justify-between gap-3">
            <div><p class="text-[11px] font-semibold uppercase tracking-wider text-gray-400">Счёт на продление</p><p class="mt-0.5 font-mono text-sm font-bold">№ ${escHtml(inv.code)}</p></div>
            ${qr ? `<img src="${qr}" alt="QR-код для оплаты в monobank" class="hidden sm:block w-20 h-20 rounded-xl border border-gray-200 dark:border-gray-700 bg-white p-1">` : ''}
          </div>
          <dl class="mt-2">
            ${row('Тариф', `<span class="truncate">${escHtml(renewTariffLine(inv))}</span>`)}
            ${row('Срок', escHtml(r.expired ? `${monthsWord(inv.months)} с момента оплаты` : `ещё ${monthsWord(inv.months)} после ${fmtDate(r.endsAt)}`))}
            ${card ? row('Карта банки', `<span class="font-mono">${escHtml(card)}</span>`, copy(card.replace(/\s+/g, ''), 'номер карты')) : ''}
            ${row('Код в комментарий', `<span class="font-mono font-bold">${escHtml(inv.code)}</span>`, copy(inv.code, 'код'))}
            ${row('К оплате', `<span class="text-2xl font-extrabold">${fmtUah(inv.uah)}</span><span class="ml-1.5 text-xs text-gray-400">$${escHtml(inv.usd)}</span>`)}
          </dl>
        </div>
        <div class="mt-4 grid gap-2">
          <a data-renew-pay href="${escHtml(link)}" target="_blank" rel="noopener" class="h-12 rounded-xl bg-[#141414] hover:bg-black text-white font-bold inline-flex items-center justify-center gap-2"><i data-lucide="credit-card" class="w-4 h-4"></i> Оплатить ${fmtUah(inv.uah)} в monobank</a>
          <p data-renew-after class="hidden text-center text-xs text-gray-500 dark:text-gray-400">Оплатили? Нажмите «Я оплатил», и мы включим продление быстрее.</p>
          <div class="grid grid-cols-2 gap-2">
            <a href="${preview ? '#' : `billing.html#claim=${encodeURIComponent(inv.id)}`}" ${preview ? 'data-renew-demo' : ''} class="h-11 rounded-xl bg-blue-600 hover:bg-blue-700 text-white text-sm font-semibold inline-flex items-center justify-center">Я оплатил</a>
            <button type="button" data-renew-skip class="h-11 rounded-xl bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 text-sm font-semibold">Пропустить</button>
          </div>
          <a href="billing.html#payTariff" class="mt-1 text-center text-xs font-medium text-gray-500 hover:text-gray-900 dark:hover:text-white">Изменить места или срок</a>
        </div>
        <p class="mt-3 text-[11px] leading-relaxed text-gray-400 text-center">Сами деньги не спишутся: оплата только по вашей кнопке.</p>
      </div>`;
    document.body.appendChild(el);
    const close = () => { if (!preview) skipRenew(r.endsAt); el.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    el.querySelectorAll('[data-renew-skip]').forEach((b) => { b.onclick = close; });
    el.addEventListener('click', (e) => { if (e.target === el) close(); });
    if (preview) el.querySelectorAll('[data-renew-pay], [data-renew-demo]').forEach((a) => a.addEventListener('click', (e) => e.preventDefault()));
    el.querySelector('[data-renew-pay]').addEventListener('click', () => { const a = el.querySelector('[data-renew-after]'); if (a) a.classList.remove('hidden'); });
    el.querySelectorAll('[data-renew-copy]').forEach((b) => b.addEventListener('click', () => {
      const v = b.getAttribute('data-renew-copy');
      const done = () => { b.innerHTML = '<i data-lucide="check" class="w-4 h-4 text-green-500"></i>'; if (global.lucide) lucide.createIcons({ root: b }); setTimeout(() => { b.innerHTML = '<i data-lucide="copy" class="w-4 h-4"></i>'; if (global.lucide) lucide.createIcons({ root: b }); }, 1500); };
      if (navigator.clipboard) navigator.clipboard.writeText(v).then(done).catch(() => {}); else done();
    }));
    if (global.lucide) lucide.createIcons({ root: el });
    return true;
  }
  /** Окно продления, если пора. true — окно показано (тогда карточку лимита не показываем) */
  async function checkRenewal(b) {
    if (!renewWindow(b) || !global.BlockoAPI) return false;
    const force = /[?&]renew=1(&|$)/.test(location.search);
    const r = await global.BlockoAPI.call('renewalOffer', { create: true });
    if (!r || !r.due || !r.invoice || r.invoice.status !== 'issued') return false;
    if (!force && renewSkipped(r.endsAt)) return false;
    return renewModal(r);
  }

  /** ?renew=preview — показать окно продления на примере: цена по вашим местам, счёт не создаётся, оплата отключена */
  async function previewRenewal(b) {
    const team = b && b.plan === 'team';
    const seats = Math.max(1, Number(team ? b.paidSeats : 0) || Math.max(0, (Number(b && b.editorsUsed) || 0) - 2) || 1);
    const q = await global.BlockoAPI.call('quoteInvoice', { seats, months: 1 }).catch(() => null);
    const end = team && Number(b.paidUntil) > Date.now() ? Number(b.paidUntil) : Date.now() + 3 * DAY;
    return renewModal({
      kind: team ? 'team' : 'trial', daysLeft: 3, expired: false, endsAt: end,
      invoice: { id: 'preview', code: 'BLK-0000', seats, months: 1, packs: {}, uah: q ? q.uah : 0, usd: q ? q.usd : 0 },
    }, { preview: true });
  }
  /** Проверка при открытии рабочего пространства: окно продления или уведомление о лимите, если пора */
  async function check() {
    try {
      const b = await get();
      if (/[?&]renew=preview(&|$)/.test(location.search) && global.BlockoAPI) { await previewRenewal(b); return; }
      const shown = await checkRenewal(b).catch(() => false);
      if (!shown) notify(b);
      return b;
    } catch (e) { return null; }
  }

  // ---------- загрузка файлов ----------
  function uploadError(code, message) { const e = new Error(message || code); e.code = code; return e; }

  async function upload(file, { kind, boardId } = {}) {
    const base = global.BlockoAPI ? await global.BlockoAPI.endpoint() : '';
    if (!base) throw uploadError('backend-unavailable', '');
    const user = global.firebase && firebase.auth().currentUser;
    if (!user) throw uploadError('unauthenticated', 'Войдите в аккаунт.');
    const send = async (refresh) => {
      const fd = new FormData();
      fd.append('kind', kind);
      if (boardId) fd.append('boardId', boardId);
      fd.append('file', file, file.name || 'file');
      let res;
      try {
        res = await fetch(`${base}/upload`, { method: 'POST', headers: { Authorization: `Bearer ${await user.getIdToken(!!refresh)}` }, body: fd });
      } catch (e) { throw uploadError('backend-unavailable', ''); }
      const body = await res.json().catch(() => null);
      if (body && body.result) return body.result;
      const er = (body && body.error) || {};
      if (er.status === 'unauthenticated' && !refresh) return send(true);
      if (!body || res.status >= 500) throw uploadError('backend-unavailable', '');
      throw uploadError(String(er.status || 'internal'), String(er.message || ''));
    };
    const result = await send(false);
    invalidate();
    if (result.storage && result.storage.over) get().then((b) => notify(b, { force: true })).catch(() => {});
    return result;
  }

  async function legacyImgbb(file) {
    const fd = new FormData();
    fd.append('image', file);
    const res = await fetch(`https://api.imgbb.com/1/upload?key=${global.IMGBB_KEY}`, { method: 'POST', body: fd });
    const data = await res.json();
    if (!data || !data.success) throw uploadError('internal', 'Не удалось загрузить картинку.');
    return { url: data.data.url, thumb: (data.data.thumb && data.data.thumb.url) || data.data.display_url || data.data.url, store: 'imgbb-direct' };
  }

  /**
   * Картинка: через сервер (учёт хранилища); если сервер недоступен — напрямую на imgbb, как раньше.
   * Хранилище заполнено → показываем уведомление и бросаем ошибку с code 'storage_full'.
   */
  async function uploadImage(file, opts) {
    try {
      return await upload(file, opts);
    } catch (e) {
      if (e.code === 'backend-unavailable' || e.code === 'unauthenticated' || (e.code === 'not-found' && !e.message)) return legacyImgbb(file);
      throw handleLimitError(e);
    }
  }

  /** Файл чата: через сервер в R2. null — хранилища файлов ещё нет, сайт сохраняет файл как раньше */
  async function uploadFile(file, opts) {
    try {
      return await upload(file, opts);
    } catch (e) {
      if (e.message === 'storage_unavailable' || e.code === 'backend-unavailable') return null;
      throw handleLimitError(e);
    }
  }

  function handleLimitError(e) {
    if (e && e.code === 'resource-exhausted' && e.message === 'storage_full') {
      get({ force: true }).then((b) => notify(b, { reason: 'storage_full' })).catch(() => {});
      const er = uploadError('storage_full', 'Хранилище команды заполнено.');
      er.handled = true;
      return er;
    }
    return e;
  }

  global.BlockoBilling = {
    PRICES, PAY, uah, fmtUah, jarLink, countdown, checkRenewal, fmtBytes, pct, level, plural, daysLeft, fmtDate, meter, editorsMeter, storageMeter,
    get, invalidate, ownerStatus, notify, check, upload, uploadImage, uploadFile,
  };
})(window);
