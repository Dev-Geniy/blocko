// ==========================================
// Новогодний подарок: окно с поздравлением, рулетка призов и новогодняя акция с таймером.
//
// Открывается нажатием на подарок во дворе офиса (city/office-app.js) или по ссылке ?newyear=preview
// на главной и в офисе. Приз выбирает сервер (giftOpen, worker/src/gifts.js): один на аккаунт за сезон,
// повторное открытие показывает уже выигранный. Предпросмотр крутит рулетку и ничего не сохраняет;
// в демо без входа рулетка крутится на устройстве и зовёт войти.
// Тексты на русском: i18n.js переводит их на язык интерфейса сам.
// ==========================================
(function (global) {
  'use strict';

  const PRIZES = {
    storage270: { icon: '💾', short: '+270 МБ', title: '+270 МБ к хранилищу', text: 'Место для файлов и задач вырастет на 270 МБ и останется на весь 2027 год.' },
    video20: { icon: '🎥', short: '+20 ч видео', title: '+20 часов видео в созвонах', text: 'Каждый месяц на 20 часов видео больше, три месяца подряд. На бесплатном тарифе — +5 часов в неделю.' },
    seat1: { icon: '👤', short: '+1 место', title: '+1 место редактора', text: 'Ещё один человек в команде бесплатно на 3 месяца.' },
    off27usd: { icon: '💵', short: '−$27', title: 'Скидка $27', text: 'Скидка $27 на счёт за тариф «Команда» до 31 марта. Сработает сама, когда вы получите счёт. Не складывается с новогодней акцией.' },
    off27pct: { icon: '🏷️', short: '−27%', title: 'Скидка 27%', text: 'Скидка 27% (до $50) на счёт за тариф «Команда» до 31 марта. Сработает сама, когда вы получите счёт. Не складывается с новогодней акцией.' },
    trial30: { icon: '⏳', short: '+30 дней', title: '+30 дней пробного', text: 'Пробный месяц продлён на 30 дней: вся команда работает бесплатно дольше.' },
    santa: { icon: '🎅', short: 'Шапка Деда Мороза', title: 'Шапка Деда Мороза', text: 'Редкий приз: новогодняя шапка для вашего героя в офисе. Наденьте её во «Внешности героя» → «Аксессуары».' },
  };
  const ALL = ['storage270', 'off27usd', 'video20', 'santa', 'seat1', 'off27pct', 'trial30'];
  let ORDER = ALL.filter((id) => id !== 'trial30'); // +30 дней пробного — на ленте только у тех, кто на пробном
  const WEIGHTS = { storage270: 35, video20: 20, seat1: 15, off27usd: 15, off27pct: 10, santa: 5 }; // как на сервере, для демо
  const PROMO_ENDS = Date.parse('2027-01-01T00:00:00+02:00');
  const STYLE_ID = 'nyGiftStyle';

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const api = () => global.BlockoAPI || null;
  const signedIn = () => { try { return !!(global.firebase && firebase.auth && firebase.auth().currentUser); } catch (e) { return false; } };

  function css() {
    if (document.getElementById(STYLE_ID)) return;
    const st = document.createElement('style');
    st.id = STYLE_ID;
    st.textContent = `
      .nyg-back { position: fixed; inset: 0; z-index: 120; display: flex; align-items: center; justify-content: center; padding: 12px; background: rgba(2,6,23,.62); backdrop-filter: blur(6px); }
      .nyg { position: relative; width: 100%; max-width: 460px; max-height: 94dvh; overflow-y: auto; border-radius: 28px; color: #fff;
        background: radial-gradient(120% 80% at 50% -10%, #b91c1c 0%, #7f1d1d 38%, #14532d 100%); box-shadow: 0 30px 80px -20px rgba(0,0,0,.7), inset 0 0 0 1px rgba(255,255,255,.12); }
      .nyg-snow { position: absolute; inset: 0; overflow: hidden; pointer-events: none; border-radius: inherit; }
      .nyg-snow i { position: absolute; top: -10px; width: 6px; height: 6px; border-radius: 50%; background: #fff; opacity: .8; animation: nyg-fall linear infinite; }
      @keyframes nyg-fall { to { transform: translate3d(var(--dx, 20px), 720px, 0); } }
      .nyg-in { position: relative; padding: 22px 20px 20px; }
      .nyg-x { position: absolute; top: 12px; right: 12px; width: 36px; height: 36px; border-radius: 12px; background: rgba(255,255,255,.12); color: #fff; font-size: 20px; line-height: 36px; text-align: center; }
      .nyg-x:hover { background: rgba(255,255,255,.22); }
      .nyg h2 { font-size: 26px; font-weight: 800; letter-spacing: -.02em; text-align: center; margin: 6px 0 0; }
      .nyg-lead { margin: 8px auto 0; max-width: 360px; text-align: center; font-size: 14px; line-height: 1.5; color: rgba(255,255,255,.86); }
      .nyg-box { margin: 16px auto 0; width: 92px; height: 92px; font-size: 64px; line-height: 92px; text-align: center; animation: nyg-bob 2.2s ease-in-out infinite; filter: drop-shadow(0 10px 18px rgba(0,0,0,.4)); }
      @keyframes nyg-bob { 50% { transform: translateY(-6px) rotate(-4deg); } }
      .nyg-reel { position: relative; margin-top: 16px; height: 108px; overflow: hidden; border-radius: 18px; background: rgba(0,0,0,.28); box-shadow: inset 0 0 0 1px rgba(255,255,255,.14); }
      .nyg-reel::before, .nyg-reel::after { content: ''; position: absolute; top: 0; bottom: 0; width: 48px; z-index: 2; pointer-events: none; }
      .nyg-reel::before { left: 0; background: linear-gradient(90deg, rgba(20,10,10,.85), transparent); }
      .nyg-reel::after { right: 0; background: linear-gradient(-90deg, rgba(20,10,10,.85), transparent); }
      .nyg-pin { position: absolute; left: 50%; top: 4px; bottom: 4px; width: 3px; margin-left: -1.5px; z-index: 3; border-radius: 2px; background: #facc15; box-shadow: 0 0 12px #facc15; }
      .nyg-strip { position: absolute; left: 0; top: 10px; display: flex; gap: 8px; will-change: transform; }
      .nyg-tile { flex: 0 0 96px; height: 88px; border-radius: 14px; background: rgba(255,255,255,.1); box-shadow: inset 0 0 0 1px rgba(255,255,255,.12); display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 4px; }
      .nyg-tile b { font-size: 30px; line-height: 1; }
      .nyg-tile span { font-size: 12px; font-weight: 700; text-align: center; padding: 0 6px; line-height: 1.15; }
      .nyg-tile.is-win { background: #facc15; color: #422006; box-shadow: 0 0 0 2px #fde68a, 0 0 24px rgba(250,204,21,.7); }
      .nyg-btn { display: flex; align-items: center; justify-content: center; gap: 8px; width: 100%; height: 52px; margin-top: 14px; border-radius: 16px; font-weight: 800; font-size: 16px; color: #422006; background: linear-gradient(180deg, #fde047, #f59e0b); box-shadow: 0 10px 24px -10px rgba(245,158,11,.8); }
      .nyg-btn:disabled { opacity: .6; }
      .nyg-btn--ghost { color: #fff; background: rgba(255,255,255,.14); box-shadow: none; }
      .nyg-win { margin-top: 14px; padding: 14px; border-radius: 18px; background: rgba(255,255,255,.95); color: #111827; text-align: center; animation: nyg-pop .45s cubic-bezier(.2,1.4,.4,1); }
      @keyframes nyg-pop { from { transform: scale(.85); opacity: 0; } }
      .nyg-win .nyg-ic { font-size: 40px; }
      .nyg-win h3 { margin: 4px 0 0; font-size: 20px; font-weight: 800; }
      .nyg-win p { margin: 6px 0 0; font-size: 13px; line-height: 1.45; color: #4b5563; }
      .nyg-note { margin-top: 10px; text-align: center; font-size: 12px; color: rgba(255,255,255,.75); }
      .nyg-deal { margin-top: 16px; padding: 14px; border-radius: 18px; background: rgba(10,15,34,.72); box-shadow: inset 0 0 0 1px rgba(250,204,21,.35); }
      .nyg-deal small { display: block; font-size: 11px; font-weight: 800; letter-spacing: .08em; text-transform: uppercase; color: #fde047; }
      .nyg-deal b.t { display: block; margin-top: 4px; font-size: 15px; line-height: 1.35; }
      .nyg-clock { display: flex; gap: 6px; margin-top: 10px; }
      .nyg-clock div { flex: 1; padding: 6px 0; border-radius: 10px; background: rgba(255,255,255,.08); text-align: center; }
      .nyg-clock b { display: block; font-size: 20px; font-weight: 800; font-variant-numeric: tabular-nums; }
      .nyg-clock span { font-size: 10px; color: rgba(255,255,255,.65); }
      .nyg-left { margin-top: 8px; font-size: 12px; color: rgba(255,255,255,.8); }
      .nyg-deal a { display: flex; align-items: center; justify-content: center; height: 44px; margin-top: 10px; border-radius: 12px; font-weight: 700; color: #0a0f22; background: #fde047; }
      @media (prefers-reduced-motion: reduce) { .nyg-snow, .nyg-box { animation: none; display: none; } .nyg-strip { transition: none !important; } }
    `;
    document.head.appendChild(st);
  }

  function snow(n = 28) {
    let h = '';
    for (let k = 0; k < n; k++) {
      const s = 3 + Math.random() * 5;
      h += `<i style="left:${Math.random() * 100}%;width:${s}px;height:${s}px;opacity:${0.4 + Math.random() * 0.5};--dx:${-30 + Math.random() * 60}px;animation-duration:${6 + Math.random() * 8}s;animation-delay:${-Math.random() * 12}s"></i>`;
    }
    return h;
  }
  const yearNow = () => { const d = new Date(); return d.getMonth() === 11 ? d.getFullYear() + 1 : d.getFullYear(); };
  const tile = (id) => `<div class="nyg-tile" data-prize="${id}"><b>${PRIZES[id].icon}</b><span>${esc(PRIZES[id].short)}</span></div>`;
  function demoPick() {
    const list = Object.entries(WEIGHTS);
    let x = Math.random() * list.reduce((s, [, w]) => s + w, 0);
    for (const [id, w] of list) { x -= w; if (x < 0) return id; }
    return 'storage270';
  }
  const pad = (n) => String(n).padStart(2, '0');

  function dealHtml(promo) {
    const p = promo || {};
    const seat = p.seatUsd || 29, old = p.oldSeatUsd || 40, from = p.fromSeats || 10;
    const left = typeof p.left === 'number' ? `<div class="nyg-left">Осталось ${p.left} из ${p.limit || 100} команд</div>` : '';
    return `<div class="nyg-deal">
      <small>Официальная новогодняя акция</small>
      <b class="t">«Команда» на весь 2027 год одной оплатой: от ${from} мест по $${seat} за место вместо $${old}</b>
      <div class="nyg-clock" data-clock>${['дней', 'часов', 'минут', 'секунд'].map((u) => `<div><b>00</b><span>${u}</span></div>`).join('')}</div>
      <div class="nyg-left">Акция действует до 31 декабря включительно.</div>${left}
      <a href="billing.html#promo">Забрать акцию</a>
    </div>`;
  }
  function tick(el, endsAt) {
    const box = el.querySelector('[data-clock]');
    if (!box) return null;
    const run = () => {
      const ms = Math.max(0, endsAt - Date.now());
      const v = [Math.floor(ms / 864e5), Math.floor(ms / 36e5) % 24, Math.floor(ms / 6e4) % 60, Math.floor(ms / 1e3) % 60];
      box.querySelectorAll('b').forEach((b, k) => { b.textContent = pad(v[k]); });
    };
    run();
    return setInterval(run, 1000);
  }

  function winHtml(id, opts) {
    const p = PRIZES[id] || PRIZES.storage270;
    let note = '';
    if (opts.demo) note = '<p><b>Это демо.</b> Войдите в Blocko, чтобы открыть свой настоящий подарок.</p>';
    else if (opts.preview) note = '<p><b>Предпросмотр:</b> приз не сохранён, ваш настоящий подарок ещё ждёт вас во дворе офиса.</p>';
    else if (opts.already) note = '<p>Этот подарок вы уже открыли. Один подарок на человека.</p>';
    return `<div class="nyg-win"><div class="nyg-ic">${p.icon}</div><h3>${esc(p.title)}</h3><p>${esc(p.text)}</p>${note}</div>`;
  }

  /** Прокрутить ленту так, чтобы под указателем встала плитка с призом */
  function spin(el, id, quick) {
    const reel = el.querySelector('[data-reel]');
    const strip = el.querySelector('[data-strip]');
    if (!ORDER.includes(id)) ORDER = ORDER.concat(id);
    const rounds = quick ? 1 : 5;
    let html = '';
    for (let r = 0; r < rounds + 1; r++) html += ORDER.map(tile).join('');
    strip.innerHTML = html;
    const tiles = strip.querySelectorAll('.nyg-tile');
    const target = rounds * ORDER.length + ORDER.indexOf(id);
    const t = tiles[target];
    const step = t.offsetWidth + 8;
    const jitter = quick ? 0 : (Math.random() - 0.5) * (t.offsetWidth * 0.6);
    const x = target * step + t.offsetWidth / 2 - reel.offsetWidth / 2 + jitter;
    const reduce = global.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    return new Promise((done) => {
      if (quick || reduce) { strip.style.transform = `translate3d(${-x}px,0,0)`; t.classList.add('is-win'); done(); return; }
      strip.style.transition = 'none';
      strip.style.transform = 'translate3d(0,0,0)';
      void strip.offsetWidth;
      strip.style.transition = 'transform 4.6s cubic-bezier(.12,.72,.08,1)';
      strip.style.transform = `translate3d(${-x}px,0,0)`;
      setTimeout(() => { t.classList.add('is-win'); done(); }, 4700);
    });
  }

  /**
   * Открыть окно. opts.preview — посмотреть без сохранения; opts.demo — демо без входа.
   * opts.onPrize(id) — сообщить офису о призе (шапка Деда Мороза появится в редакторе внешности).
   */
  async function open(opts = {}) {
    css();
    const prev = document.getElementById('nyGift');
    if (prev) prev.remove();
    const demo = !!opts.demo || !signedIn() || !api();
    const preview = !demo && !!opts.preview;
    let status = null;
    if (!demo) status = await api().call('giftStatus', {}).catch(() => null);
    const promo = (status && status.promo) || null;
    const pool = status && Array.isArray(status.pool) ? status.pool : [];
    ORDER = ALL.filter((id) => id !== 'trial30' || pool.includes('trial30'));
    const had = status && status.gift ? status.gift.prize : null;
    const back = document.createElement('div');
    back.id = 'nyGift';
    back.className = 'nyg-back';
    back.setAttribute('role', 'dialog');
    back.setAttribute('aria-modal', 'true');
    back.setAttribute('aria-labelledby', 'nygTitle');
    const closedSeason = !demo && !preview && status && !status.season;
    back.innerHTML = `<div class="nyg"><div class="nyg-snow">${snow()}</div><div class="nyg-in">
      <button type="button" class="nyg-x" data-x aria-label="Закрыть">×</button>
      <div class="nyg-box" aria-hidden="true">🎁</div>
      <h2 id="nygTitle">С Новым ${yearNow()} годом!</h2>
      <p class="nyg-lead">Команда Blocko поздравляет вас с Новым годом! Пусть в новом году будет сильная команда, понятные задачи и спокойные дедлайны. А это — подарок от нас.</p>
      <div class="nyg-reel" data-reel><div class="nyg-pin"></div><div class="nyg-strip" data-strip>${ORDER.concat(ORDER).map(tile).join('')}</div></div>
      <div data-res></div>
      ${closedSeason ? '<p class="nyg-note">Подарки открываются с 20 декабря по 15 января.</p>' : `<button type="button" class="nyg-btn" data-go>${had && !preview ? 'Посмотреть мой подарок' : 'Открыть подарок'}</button>`}
      <p class="nyg-note">${preview ? 'Предпросмотр: можно крутить сколько угодно, ничего не сохраняется.' : demo ? 'В демо рулетка крутится понарошку.' : 'Один подарок на человека. Приз выбирается случайно.'}</p>
      ${dealHtml(promo)}
    </div></div>`;
    document.body.appendChild(back);
    const timer = tick(back, (promo && promo.endsAt) || PROMO_ENDS);
    const close = () => { if (timer) clearInterval(timer); back.remove(); document.removeEventListener('keydown', onKey); };
    const onKey = (e) => { if (e.key === 'Escape') close(); };
    document.addEventListener('keydown', onKey);
    back.addEventListener('click', (e) => { if (e.target === back || e.target.closest('[data-x]')) close(); });
    const go = back.querySelector('[data-go]');
    const res = back.querySelector('[data-res]');
    if (had && !preview) { await spin(back, had, true); res.innerHTML = winHtml(had, { already: true }); if (go) go.remove(); if (opts.onPrize) opts.onPrize(had); return; }
    if (go) go.addEventListener('click', async () => {
      go.disabled = true;
      res.innerHTML = '';
      let r;
      try {
        r = demo ? { prize: demoPick() } : await api().call('giftOpen', preview ? { preview: true } : {});
      } catch (e) {
        go.disabled = false;
        res.innerHTML = `<p class="nyg-note">${esc((e && e.message) || 'Не получилось открыть подарок. Попробуйте ещё раз.')}</p>`;
        return;
      }
      await spin(back, r.prize, !!r.already);
      res.innerHTML = winHtml(r.prize, { demo, preview, already: !!r.already });
      if (demo || preview) { go.disabled = false; go.textContent = demo ? 'Крутить ещё раз' : 'Ещё раз (предпросмотр)'; go.classList.add('nyg-btn--ghost'); }
      else { go.remove(); if (typeof global.fireConfetti === 'function') global.fireConfetti(); if (opts.onPrize) opts.onPrize(r.prize); }
      if (demo) res.insertAdjacentHTML('beforeend', '<a class="nyg-btn" href="index.html" style="text-decoration:none">Войти и открыть свой подарок</a>');
    });
  }

  /** Мой приз этого сезона (или null) — офису для шапки Деда Мороза */
  async function mine() {
    if (!signedIn() || !api()) return null;
    const s = await api().call('giftStatus', {}).catch(() => null);
    return s && s.gift ? s.gift.prize : null;
  }

  global.BlockoNewYearGift = { open, mine, PRIZES };
  // ?newyear=preview — посмотреть окно без сохранения приза (главная и офис)
  if (/[?&]newyear=preview(&|$)/.test(location.search)) {
    const start = () => setTimeout(() => open({ preview: true }), 1200);
    const wait = () => {
      try { if (global.firebase && firebase.auth) { const off = firebase.auth().onAuthStateChanged(() => { off(); start(); }); return; } } catch (e) { /* без firebase */ }
      start();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', wait); else wait();
  }
})(typeof window !== 'undefined' ? window : globalThis);
