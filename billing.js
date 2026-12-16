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

  /** Проверка при открытии рабочего пространства: показать уведомление, если пора */
  async function check() {
    try {
      const b = await get();
      notify(b);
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
    PRICES, PAY, uah, fmtUah, jarLink, countdown, fmtBytes, pct, level, plural, daysLeft, fmtDate, meter, editorsMeter, storageMeter,
    get, invalidate, ownerStatus, notify, check, upload, uploadImage, uploadFile,
  };
})(window);
