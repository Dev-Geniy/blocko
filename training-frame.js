// ==========================================
// BLOCKO — безопасный показ обучающей страницы (HTML от Claude) в изолированном окне.
// iframe sandbox без allow-same-origin: у страницы нет доступа к сайту, аккаунту и базе.
// CSP запрещает сетевые запросы и отправку форм. Ссылки href="#card:ID" передаются
// родителю (открыть карточку), внешние ссылки открываются в новой вкладке.
// ==========================================
(function (global) {
  'use strict';

  const CSP = "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline' https://fonts.googleapis.com; "
    + "font-src https://fonts.gstatic.com data:; img-src https: data: blob:; media-src https: data:; form-action 'none'; base-uri 'none'";

  // Выполняется внутри обучения (в изоляции): перехват ссылок на карточки и внешних ссылок
  const BRIDGE = `<script>(function(){document.addEventListener('click',function(e){var a=e.target&&e.target.closest?e.target.closest('a[href]'):null;if(!a)return;var h=a.getAttribute('href')||'';if(h.indexOf('#card:')===0){e.preventDefault();parent.postMessage({blocko:'card',id:h.slice(6)},'*');return;}if(/^https?:/i.test(h)){a.setAttribute('target','_blank');a.setAttribute('rel','noopener noreferrer');}},true);})();<\/script>`;

  /** Документ для srcdoc: CSP и мост — до любого содержимого обучения */
  function build(html) {
    const body = String(html || '').replace(/^\s*<!doctype[^>]*>/i, '');
    return `<!DOCTYPE html><meta charset="utf-8"><meta http-equiv="Content-Security-Policy" content="${CSP}"><meta name="viewport" content="width=device-width, initial-scale=1">${BRIDGE}${body}`;
  }

  /**
   * Показать обучение в iframe. onCard(id) — клик по ссылке на карточку.
   * Возвращает функцию отключения слушателя.
   */
  function mount(frame, html, onCard) {
    frame.setAttribute('sandbox', 'allow-scripts allow-popups allow-popups-to-escape-sandbox');
    frame.setAttribute('referrerpolicy', 'no-referrer');
    frame.setAttribute('loading', 'eager');
    frame.srcdoc = build(html);
    const listener = (e) => {
      if (e.source !== frame.contentWindow) return;
      const d = e.data;
      if (d && d.blocko === 'card' && typeof d.id === 'string' && /^[A-Za-z0-9_-]{1,128}$/.test(d.id) && onCard) onCard(d.id);
    };
    global.addEventListener('message', listener);
    return () => global.removeEventListener('message', listener);
  }

  global.BlockoTrainingFrame = { build, mount };
})(window);
