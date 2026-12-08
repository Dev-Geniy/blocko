/* Лента внизу доски: «Подключите Claude», если у пользователя ещё нет подключения.
   Проверка подключения: операция Worker listClaudeConnections. Результат кэшируется,
   чтобы не дёргать сервер при каждом открытии доски. Кнопка «Подключить» открывает
   окно из claude-connect.js. «×» прячет ленту на 7 дней. */
(function () {
  'use strict';

  const KEY_CONNECTED = 'blocko_claude_connected'; // время последней проверки «подключён»
  const KEY_NOT = 'blocko_claude_not_connected';   // время последней проверки «не подключён»
  const KEY_HIDDEN = 'blocko_claude_banner_hidden';
  const DAY = 86400000;
  // Свой файл логотипа можно положить в assets/claude-logo.svg (по правилам бренда Anthropic);
  // пока его нет, показываем нейтральный значок «искры».
  const LOGO = 'assets/claude-logo.svg';
  const MESSAGES = [
    'Подключите Claude к Blocko — он сам создаст задачи, таблицы и доски по вашей просьбе',
    'Спросите Claude: «Что у меня просрочено?»',
    'Скажите: «Перенеси задачу Отчёт в Готово» — и карточка переедет',
    'Claude не удаляет навсегда: только архив, и все его правки помечены',
  ];

  const ls = {
    get(k) { try { return Number(localStorage.getItem(k)) || 0; } catch (e) { return 0; } },
    set(k, v) { try { localStorage.setItem(k, String(v)); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };

  const CSS = `
  #claudeBanner{position:fixed;left:12px;right:12px;bottom:12px;z-index:60;display:flex;align-items:center;gap:10px;height:48px;padding:0 6px 0 10px;border-radius:16px;background:#1f1a17;color:#f5efe9;box-shadow:0 10px 30px rgba(0,0,0,.35);border:1px solid rgba(217,119,87,.35);font:500 13px/1 system-ui,-apple-system,Segoe UI,sans-serif;max-width:980px;margin:0 auto}
  body.bm-on #claudeBanner{bottom:calc(64px + env(safe-area-inset-bottom));left:8px;right:8px}
  #claudeBanner .cb-logo{width:26px;height:26px;flex:none;display:flex;align-items:center;justify-content:center;border-radius:8px;background:rgba(217,119,87,.15);color:#d97757}
  #claudeBanner .cb-logo img{width:20px;height:20px}
  #claudeBanner .cb-plus{flex:none;font-weight:800;font-size:16px;color:#d97757}
  #claudeBanner .cb-track{flex:1;min-width:0;overflow:hidden;white-space:nowrap;-webkit-mask-image:linear-gradient(90deg,transparent,#000 24px,#000 calc(100% - 24px),transparent);mask-image:linear-gradient(90deg,transparent,#000 24px,#000 calc(100% - 24px),transparent)}
  #claudeBanner .cb-run{display:inline-block;animation:cbRun 40s linear infinite}
  #claudeBanner:hover .cb-run{animation-play-state:paused}
  #claudeBanner .cb-run span{margin-right:48px}
  #claudeBanner .cb-run span::before{content:"✦";color:#d97757;margin-right:10px}
  #claudeBanner .cb-go{flex:none;height:34px;padding:0 14px;border:0;border-radius:10px;background:#d97757;color:#fff;font-weight:700;font-size:13px;cursor:pointer}
  #claudeBanner .cb-go:hover{background:#c4643f}
  #claudeBanner .cb-x{flex:none;width:30px;height:30px;border:0;border-radius:8px;background:transparent;color:#a8a29e;font-size:16px;cursor:pointer}
  #claudeBanner .cb-x:hover{background:rgba(255,255,255,.08);color:#fff}
  @keyframes cbRun{from{transform:translateX(0)}to{transform:translateX(-50%)}}
  @media (prefers-reduced-motion:reduce){#claudeBanner .cb-run{animation:none}}
  @media (max-width:520px){#claudeBanner .cb-plus{display:none}#claudeBanner .cb-go{padding:0 10px}}`;

  const SPARK = '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M12 3l1.9 5.1L19 10l-5.1 1.9L12 17l-1.9-5.1L5 10l5.1-1.9z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/></svg>';

  function el(tag, cls, text) {
    const e = document.createElement(tag);
    if (cls) e.className = cls;
    if (text !== undefined) e.textContent = text;
    return e;
  }

  function show() {
    if (document.getElementById('claudeBanner')) return;
    const style = el('style');
    style.textContent = CSS;
    document.head.appendChild(style);

    const bar = el('div');
    bar.id = 'claudeBanner';
    bar.setAttribute('role', 'region');
    bar.setAttribute('aria-label', 'Подключение Claude');

    const logo = el('div', 'cb-logo');
    const img = new Image();
    img.alt = 'Claude';
    img.onload = () => { logo.textContent = ''; logo.appendChild(img); };
    img.src = LOGO;
    logo.innerHTML = SPARK;
    bar.appendChild(logo);
    bar.appendChild(el('span', 'cb-plus', '+'));

    const track = el('div', 'cb-track');
    const run = el('div', 'cb-run');
    MESSAGES.concat(MESSAGES).forEach((m) => run.appendChild(el('span', '', m)));
    track.appendChild(run);
    bar.appendChild(track);

    const go = el('button', 'cb-go', 'Подключить');
    go.type = 'button';
    go.onclick = () => {
      if (window.BlockoClaude) window.BlockoClaude.open();
      else location.href = 'index.html';
    };
    bar.appendChild(go);

    const x = el('button', 'cb-x', '✕');
    x.type = 'button';
    x.title = 'Скрыть на неделю';
    x.setAttribute('aria-label', 'Скрыть на неделю');
    x.onclick = () => { ls.set(KEY_HIDDEN, Date.now()); bar.remove(); };
    bar.appendChild(x);

    document.body.appendChild(bar);
  }

  function hide() { const b = document.getElementById('claudeBanner'); if (b) b.remove(); }

  async function check() {
    const now = Date.now();
    if (now - ls.get(KEY_HIDDEN) < 7 * DAY) return;
    if (now - ls.get(KEY_CONNECTED) < 7 * DAY) return;          // недавно видели подключение
    if (now - ls.get(KEY_NOT) < 6 * 3600000) { show(); return; } // недавно проверяли: не подключён
    try {
      const res = await window.BlockoAPI.call('listClaudeConnections', {});
      if (res && res.connections && res.connections.length) {
        ls.set(KEY_CONNECTED, now); ls.del(KEY_NOT); hide();
      } else {
        ls.set(KEY_NOT, now); ls.del(KEY_CONNECTED); show();
      }
    } catch (e) { /* сервер недоступен — ленту не показываем */ }
  }

  // Окно подключения сообщает об изменениях — сбрасываем кэш
  window.addEventListener('blocko:claude-connections', (e) => {
    const n = e && e.detail && e.detail.count;
    if (n > 0) { ls.set(KEY_CONNECTED, Date.now()); ls.del(KEY_NOT); hide(); }
    else { ls.del(KEY_CONNECTED); ls.set(KEY_NOT, Date.now()); }
  });

  function start() {
    if (!window.firebase || !window.BlockoAPI) return;
    firebase.auth().onAuthStateChanged((user) => { if (user && !user.isAnonymous) check(); else hide(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();
})();
