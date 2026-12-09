// =====================================================================
// Blocko — полоса сбора на развитие (банка monobank «BlockoPro»).
// Виджеты send.monobank.ua встроить на сайт нельзя (X-Frame-Options: SAMEORIGIN — они для стримов),
// поэтому полосу рисуем сами по открытому API: api.monobank.ua/bank/jar/<id> → { amount, goal?, title }
// (суммы в копейках). Кэш — 5 минут, при ошибке сети блок просто не показывается.
// Полоса показывается, только если API вернул банку BLOCKO_PAY.jarWidget.sendId.
//   • карточка внизу главной (#supportCard), можно скрыть на 30 дней;
//   • полоса в окне «Поддержать проект» (welcome.js → BlockoMonoWidget.progress()).
// Настройки — BLOCKO_PAY.jarWidget в config.js.
// =====================================================================
(function () {
  'use strict';

  const API = 'https://api.monobank.ua/bank/jar/';
  const HIDE_KEY = 'blocko_support_hidden_until';
  const CACHE_KEY = 'blocko_jar_cache';
  const TTL = 5 * 60 * 1000;
  const cfg = () => (window.BLOCKO_PAY && window.BLOCKO_PAY.jarWidget) || null;
  const pay = () => window.BLOCKO_PAY || {};
  const fmt = (n) => `${Math.round(n).toLocaleString('ru-RU')} ₴`;
  const escHtml = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  let pending = null;
  /** { amount, goal, title } в гривнах или null */
  function load(force) {
    const c = cfg();
    if (!c || !/^[A-Za-z0-9]{10,64}$/.test(c.jar || '')) return Promise.resolve(null);
    if (!force) {
      try { const x = JSON.parse(sessionStorage.getItem(CACHE_KEY) || 'null'); if (x && x.jar === c.jar && x.sendId === c.sendId && Date.now() - x.ts < TTL) return Promise.resolve(x.data); } catch (e) { /* нет кэша */ }
    }
    if (pending) return pending;
    const ctrl = 'AbortController' in window ? new AbortController() : null;
    const timer = setTimeout(() => ctrl && ctrl.abort(), 7000);
    pending = fetch(API + c.jar, { signal: ctrl ? ctrl.signal : undefined, credentials: 'omit', referrerPolicy: 'no-referrer' })
      .then((r) => (r.ok ? r.json() : null))
      .then((j) => {
        if (!j || typeof j.amount !== 'number') return null;
        // Только своя банка: если id виджета ведёт на другую банку — не показываем чужие цифры
        if (c.sendId && j.jarId && j.jarId !== c.sendId) { console.warn('[Blocko] jarWidget.jar ведёт на банку', j.jarId, 'а ожидается', c.sendId); return null; }
        const goal = Number(j.goal) > 0 ? j.goal / 100 : Number(c.goalUah) || 0;
        const data = { amount: j.amount / 100, goal, goalFromJar: Number(j.goal) > 0, title: j.title || 'Blocko', closed: !!j.closed };
        try { sessionStorage.setItem(CACHE_KEY, JSON.stringify({ jar: c.jar, sendId: c.sendId, ts: Date.now(), data })); } catch (e) { /* приватный режим */ }
        return data;
      })
      .catch(() => null)
      .finally(() => { clearTimeout(timer); pending = null; });
    return pending;
  }

  /** Полоса: «Собрано X из Y», процент, сама полоса с мягкой анимацией заполнения */
  function barHtml(d, tone) {
    const c = cfg() || {};
    const pct = d.goal ? Math.min(100, (d.amount / d.goal) * 100) : 0;
    const shown = d.goal ? Math.max(pct, d.amount > 0 ? 2 : 0) : 0;
    const muted = tone === 'onDark' ? 'rgba(255,255,255,.6)' : '';
    return `<div class="mw-bar" data-tone="${tone || ''}">
      <div class="mw-row"><span><b>${fmt(d.amount)}</b>${d.goal ? ` <span class="mw-muted"${muted ? ` style="color:${muted}"` : ''}>из ${fmt(d.goal)}</span>` : ' <span class="mw-muted">собрано</span>'}</span>${d.goal ? `<span class="mw-pct">${pct < 1 && d.amount > 0 ? '<1' : Math.floor(pct)}%</span>` : ''}</div>
      <div class="mw-track" role="progressbar" aria-label="Сбор на содержание Blocko" aria-valuemin="0" aria-valuemax="${Math.round(d.goal || d.amount)}" aria-valuenow="${Math.round(d.amount)}"><i style="--w:${shown.toFixed(2)}%"></i></div>
      ${d.goal && c.goalNote ? `<p class="mw-note"${muted ? ` style="color:${muted}"` : ''}>${escHtml(c.goalNote)}</p>` : ''}
    </div>`;
  }

  const css = document.createElement('style');
  css.textContent = `
    .mw-bar{width:100%}
    .mw-row{display:flex;align-items:baseline;justify-content:space-between;gap:10px;margin-bottom:8px;font-size:13px}
    .mw-row b{font-size:17px;font-weight:800;letter-spacing:-.01em;font-variant-numeric:tabular-nums}
    .mw-muted{color:#6b7280;font-size:12px}
    .dark .mw-muted{color:#9ca3af}
    .mw-pct{font-weight:700;font-size:12px;font-variant-numeric:tabular-nums;color:#0057b7}
    .dark .mw-pct,.mw-bar[data-tone=onDark] .mw-pct{color:#7cc4ff}
    .mw-note{margin:7px 0 0;font-size:11px;line-height:1.45;color:#9ca3af}
    .dark .mw-note{color:#6b7280}
    .mw-track{position:relative;height:12px;border-radius:999px;overflow:hidden;background:rgba(148,163,184,.2)}
    .mw-bar[data-tone=onDark] .mw-track{background:rgba(255,255,255,.12)}
    .mw-track i{position:absolute;inset:0 auto 0 0;width:0;border-radius:inherit;background:linear-gradient(90deg,#0057b7,#3b8dde 45%,#ffd500);animation:mwGrow 1.2s cubic-bezier(.2,.7,.2,1) .15s forwards}
    .mw-track i::after{content:"";position:absolute;inset:0;background:linear-gradient(100deg,transparent 30%,rgba(255,255,255,.45) 50%,transparent 70%);transform:translateX(-100%);animation:mwShine 2.8s ease-in-out 1.4s infinite}
    @keyframes mwGrow{to{width:var(--w)}}
    @keyframes mwShine{to{transform:translateX(100%)}}
    @media (prefers-reduced-motion:reduce){.mw-track i{animation:none;width:var(--w)}.mw-track i::after{display:none}}
  `;
  document.head.appendChild(css);

  const hiddenNow = () => { try { return Number(localStorage.getItem(HIDE_KEY) || 0) > Date.now(); } catch (e) { return false; } };

  /** Карточка сбора внизу главной */
  async function mountSupport() {
    const slot = document.getElementById('supportCard');
    if (!slot || slot.dataset.ready || hiddenNow()) return;
    slot.dataset.ready = '1';
    const d = await load(false);
    if (!d || d.closed) { slot.hidden = true; return; }
    const p = pay();
    slot.innerHTML = `
      <div class="relative overflow-hidden rounded-3xl border border-gray-200 dark:border-gray-800 bg-white dark:bg-gray-900 p-5 sm:p-6">
        <span aria-hidden="true" class="pointer-events-none absolute -top-28 -right-20 w-80 h-80 rounded-full bg-gradient-to-br from-yellow-300/25 to-sky-500/20 blur-3xl"></span>
        <div class="relative flex flex-col lg:flex-row lg:items-center gap-4 lg:gap-8">
          <div class="flex items-start gap-3 lg:w-[310px] flex-none">
            <span class="w-11 h-11 rounded-2xl flex-none flex items-center justify-center text-rose-500 bg-rose-500/10"><i data-lucide="heart-handshake" class="w-5 h-5"></i></span>
            <div class="min-w-0">
              <h3 class="font-bold text-gray-900 dark:text-white leading-tight">Blocko развивается на ваши донаты</h3>
              <p class="mt-1 text-xs text-gray-500 dark:text-gray-400">Сервер, домен и новые функции. Без рекламы — только по желанию.</p>
            </div>
          </div>
          <div class="flex-1 min-w-0 text-gray-900 dark:text-white">${barHtml(d)}</div>
          <div class="flex items-center gap-2 flex-none">
            ${p.donateJar ? `<a href="${escHtml(p.donateJar)}" target="_blank" rel="noopener" class="flex-1 lg:flex-none inline-flex items-center justify-center gap-2 h-10 px-4 rounded-xl bg-gray-900 hover:bg-black dark:bg-white dark:hover:bg-gray-100 text-white dark:text-gray-900 text-sm font-semibold transition-colors"><i data-lucide="coffee" class="w-4 h-4"></i>Поддержать</a>` : ''}
            ${p.donateCard ? `<button type="button" data-copy class="inline-flex items-center justify-center gap-2 h-10 px-3 rounded-xl border border-gray-200 dark:border-gray-800 text-sm font-semibold text-gray-700 dark:text-gray-200 hover:bg-gray-50 dark:hover:bg-gray-800 transition-colors" title="Скопировать номер карты банки"><i data-lucide="copy" class="w-4 h-4"></i><span class="hidden sm:inline">Карта</span></button>` : ''}
            <button type="button" data-hide class="w-10 h-10 rounded-xl flex items-center justify-center text-gray-400 hover:text-gray-700 dark:hover:text-gray-200 hover:bg-gray-100 dark:hover:bg-gray-800 transition-colors" title="Скрыть на 30 дней" aria-label="Скрыть на 30 дней"><i data-lucide="x" class="w-4 h-4"></i></button>
          </div>
        </div>
      </div>`;
    slot.hidden = false;
    const copy = slot.querySelector('[data-copy]');
    if (copy) copy.addEventListener('click', () => {
      navigator.clipboard.writeText(String(p.donateCard).replace(/\s+/g, '')).then(() => {
        if (typeof showSystemToast === 'function') showSystemToast('Номер карты скопирован', p.donateCard, 'check-circle', 'text-green-500', 'bg-green-50 dark:bg-green-900/30');
      }, () => {});
    });
    slot.querySelector('[data-hide]').addEventListener('click', () => {
      try { localStorage.setItem(HIDE_KEY, String(Date.now() + 30 * 864e5)); } catch (e) { /* приватный режим */ }
      slot.hidden = true;
    });
    if (window.lucide) lucide.createIcons({ root: slot });
  }

  /** Полоса для окна «Поддержать проект»: сразу возвращает элемент, заполняет его по приходу данных */
  function progress(tone) {
    const el = document.createElement('div');
    el.className = 'mw-slot';
    el.style.minHeight = '0';
    load(false).then((d) => { if (d && !d.closed) el.innerHTML = barHtml(d, tone); else el.remove(); });
    return el;
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountSupport); else mountSupport();
  window.BlockoMonoWidget = { load, progress, mountSupport };
})();
