// =====================================================================
// Blocko: языки сайта — русский (исходный), украинский, английский.
//
// Подключается первым скриптом в <head> каждой страницы.
// - Язык: ?lang=uk|en|ru в адресе → выбор человека (localStorage) → языки браузера по порядку → английский.
// - Словарь i18n/{lang}.js грузится сразу, синхронно, только если язык не русский.
// - Перевод на лету: текст и подсказки (placeholder, title, aria-label, alt) на странице и всё, что скрипты
//   добавляют потом (MutationObserver), alert/confirm/prompt, надписи на canvas (3D-офис), даты и числа.
// - Свои данные людей не трогаем: поля ввода, contenteditable, [translate="no"], .notranslate.
// - Строки с подстановками («Этаж {0}») — шаблоны; если целиком строки нет, переводятся её куски.
// Словари собирает scripts/i18n-build.js из i18n/src/*.json; новые строки ищет scripts/i18n-check.js.
// =====================================================================
(function (root) {
  'use strict';
  const LANGS = ['ru', 'uk', 'en'];
  const NAMES = { ru: 'Русский', uk: 'Українська', en: 'English' };
  const SHORT = { ru: 'RU', uk: 'UA', en: 'EN' };
  const LOCALE = { ru: 'ru-RU', uk: 'uk-UA', en: 'en-GB' };
  const KEY = 'blocko_lang';
  const VERSION = '15';
  const CYR = /[А-Яа-яЁё]/;

  /** Язык по адресу, сохранённому выбору и языкам браузера */
  function detect(search, saved, langs) {
    const q = /[?&]lang=(ru|uk|en)\b/.exec(search || '');
    if (q) return q[1];
    if (LANGS.includes(saved)) return saved;
    for (const l of langs || []) {
      const c = String(l || '').toLowerCase().slice(0, 2);
      if (c === 'uk') return 'uk';
      if (c === 'ru' || c === 'be') return 'ru';
      if (c === 'en') return 'en';
    }
    return 'en';
  }

  // ---------- перевод строки ----------
  let dict = null; // ru → перевод
  let pats = null; // шаблоны с {0}
  const cache = new Map();
  const done = new Set(); // готовые переводы
  const norm = (s) => s.replace(/\s+/g, ' ').trim();
  const escRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  function compile() {
    pats = [];
    for (const k of Object.keys(dict)) {
      if (!/\{\d\}/.test(k)) continue;
      const parts = k.split(/\{(\d)\}/);
      let re = '^';
      const order = [];
      parts.forEach((p, i) => { if (i % 2) { re += '(.+?)'; order.push(Number(p)); } else re += escRe(p); });
      try { pats.push({ re: new RegExp(`${re}$`), order, to: dict[k], lit: parts.filter((_, i) => !(i % 2)).join('').length }); } catch (e) { /* пропуск */ }
    }
    pats.sort((a, b) => b.lit - a.lit); // сначала самые конкретные
  }
  const SPLIT = /(\s*[·•|—–:;,()«»"„“”!?…/]+\s*|\s+\d[\d\s.,:%×x+−-]*\s*|^\d[\d\s.,:%×x+−-]*\s*|\s*\d[\d.,:%]*$)/;
  function core(s, depth) {
    if (Object.prototype.hasOwnProperty.call(dict, s)) return dict[s];
    if (s.length > 2000) return s;
    if (!pats) compile();
    for (const p of pats) {
      const m = p.re.exec(s);
      if (!m) continue;
      return p.to.replace(/\{(\d)\}/g, (x, n) => { const k = p.order.indexOf(Number(n)); const v = k >= 0 ? m[k + 1] : x; return depth < 2 && CYR.test(v) ? core(v, depth + 1) : v; });
    }
    // кусками: «3 задачи · сегодня» → каждый кусок отдельно
    const bits = s.split(SPLIT);
    if (bits.length > 1) {
      let changed = false;
      const out = bits.map((b) => {
        if (!b || !CYR.test(b)) return b;
        const t = b.trim();
        if (Object.prototype.hasOwnProperty.call(dict, t)) { changed = true; return b.replace(t, dict[t]); }
        return b;
      });
      if (changed) return out.join('');
    }
    return s;
  }
  /** Перевод строки интерфейса; пробелы по краям сохраняются */
  function t(s) {
    if (!dict || typeof s !== 'string' || !CYR.test(s)) return s;
    if (cache.has(s)) return cache.get(s);
    const key = norm(s);
    // уже переведённое не трогаем: украинский тоже кириллица, иначе перевод пошёл бы по кругу
    if (done.has(key)) return s;
    let r = core(key, 0);
    if (r !== key) { const lead = /^\s*/.exec(s)[0], tail = /\s*$/.exec(s)[0]; r = lead + r + tail; done.add(norm(r)); } else r = s;
    if (cache.size > 20000) { cache.clear(); done.clear(); }
    cache.set(s, r);
    return r;
  }

  // ---------- перевод страницы ----------
  const ATTRS = ['placeholder', 'title', 'aria-label', 'alt', 'data-tip', 'label'];
  const SKIP_TAG = { SCRIPT: 1, STYLE: 1, TEXTAREA: 1, CODE: 1, PRE: 1, svg: 1 };
  function skipped(el) {
    for (let e = el; e && e.nodeType === 1; e = e.parentElement) {
      if (SKIP_TAG[e.tagName] || e.isContentEditable || e.getAttribute('translate') === 'no' || (e.classList && e.classList.contains('notranslate'))) return true;
    }
    return false;
  }
  function textNode(n) {
    const v = n.nodeValue;
    if (!v || !CYR.test(v) || skipped(n.parentElement)) return;
    const r = t(v);
    if (r !== v) n.nodeValue = r;
  }
  function attrs(el) {
    for (const a of ATTRS) {
      const v = el.getAttribute(a);
      if (v && CYR.test(v)) { const r = t(v); if (r !== v) el.setAttribute(a, r); }
    }
    if (el.tagName === 'INPUT' && /^(button|submit|reset)$/i.test(el.type) && CYR.test(el.value)) { const r = t(el.value); if (r !== el.value) el.value = r; }
    if (el.tagName === 'META' && /^(description|og:title|og:description|twitter:title|twitter:description)$/.test(el.getAttribute('name') || el.getAttribute('property') || '')) {
      const v = el.getAttribute('content'); if (v && CYR.test(v)) { const r = t(v); if (r !== v) el.setAttribute('content', r); }
    }
  }
  function walk(rootNode) {
    if (!rootNode) return;
    if (rootNode.nodeType === 3) { textNode(rootNode); return; }
    if (rootNode.nodeType !== 1 && rootNode.nodeType !== 9 && rootNode.nodeType !== 11) return;
    if (rootNode.nodeType === 1) {
      if (rootNode.tagName === 'TEXTAREA') { if (!skipped(rootNode.parentElement)) attrs(rootNode); return; }
      if (skipped(rootNode)) return; attrs(rootNode);
    }
    const w = document.createTreeWalker(rootNode, 5 /* элементы и текст */, {
      acceptNode: (n) => {
        if (n.nodeType !== 1) return 1;
        if (n.getAttribute('translate') === 'no' || n.classList.contains('notranslate') || n.isContentEditable) return 2;
        if (SKIP_TAG[n.tagName]) { if (n.tagName === 'TEXTAREA') attrs(n); return 2; } // текст поля — данные человека, подсказка — интерфейс
        return 1;
      },
    });
    let n;
    while ((n = w.nextNode())) {
      if (n.nodeType === 3) { const v = n.nodeValue; if (v && CYR.test(v)) { const r = t(v); if (r !== v) n.nodeValue = r; } }
      else attrs(n);
    }
  }

  function observe() {
    const mo = new MutationObserver((list) => {
      for (const m of list) {
        if (m.type === 'characterData') textNode(m.target);
        else if (m.type === 'attributes') { const el = m.target; if (el.nodeType === 1 && !skipped(el.tagName === 'TEXTAREA' ? el.parentElement : el)) attrs(el); }
        else for (const n of m.addedNodes) walk(n);
      }
    });
    mo.observe(document.documentElement, { subtree: true, childList: true, characterData: true, attributes: true, attributeFilter: ATTRS.concat(['content', 'value']) });
  }

  // ---------- окна браузера, canvas, даты ----------
  function patchGlobals(lang) {
    for (const name of ['alert', 'confirm']) {
      const f = root[name];
      if (typeof f === 'function') root[name] = function (m) { return f.call(root, t(String(m == null ? '' : m))); };
    }
    if (typeof root.prompt === 'function') { const p = root.prompt; root.prompt = function (m, d) { return p.call(root, t(String(m == null ? '' : m)), d); }; }
    const C = root.CanvasRenderingContext2D && root.CanvasRenderingContext2D.prototype;
    if (C) for (const name of ['fillText', 'strokeText', 'measureText']) {
      const f = C[name];
      C[name] = function (s, ...rest) { return f.call(this, typeof s === 'string' ? t(s) : s, ...rest); };
    }
    // даты и числа: где в коде стоит 'ru' или 'ru-RU', берём язык сайта
    const loc = LOCALE[lang];
    const fix = (l) => (typeof l === 'string' && /^ru\b/i.test(l) ? loc : Array.isArray(l) ? l.map((x) => (/^ru\b/i.test(x) ? loc : x)) : l);
    for (const [obj, names] of [[Date.prototype, ['toLocaleDateString', 'toLocaleTimeString', 'toLocaleString']], [Number.prototype, ['toLocaleString']]]) {
      for (const name of names) { const f = obj[name]; obj[name] = function (l, o) { return f.call(this, fix(l), o); }; }
    }
    if (root.Intl && root.Proxy) for (const name of ['DateTimeFormat', 'NumberFormat', 'RelativeTimeFormat', 'PluralRules', 'ListFormat']) {
      const C0 = Intl[name];
      if (!C0) continue;
      Intl[name] = new Proxy(C0, {
        construct: (tgt, args) => new tgt(fix(args[0]), args[1]),
        apply: (tgt, self, args) => tgt(fix(args[0]), args[1]),
      });
    }
  }

  // ---------- переключатель языка ----------
  function set(lang) {
    if (!LANGS.includes(lang)) return;
    try { localStorage.setItem(KEY, lang); } catch (e) { /* без памяти */ }
    const u = new URL(location.href);
    if (u.searchParams.has('lang')) { u.searchParams.set('lang', lang); location.replace(u.toString()); } else location.reload();
  }
  /** Выпадающий список языков; ставится в любой элемент с атрибутом data-lang-switch */
  // Свой переключатель языка: кнопка и меню в стиле Blocko (не системный список)
  const GLOBE = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>';
  const CHEV = '<svg class="bl-chev" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m6 9 6 6 6-6"/></svg>';
  const CHECK = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>';
  let openMenu = null;
  function closeMenu() { if (!openMenu) return; const m = openMenu; openMenu = null; m.wrap.classList.remove('is-open'); m.btn.setAttribute('aria-expanded', 'false'); }
  function switcher(compact) {
    const wrap = document.createElement('div');
    wrap.className = 'blocko-lang';
    wrap.setAttribute('translate', 'no');
    const title = { ru: 'Язык', uk: 'Мова', en: 'Language' }[api.lang];
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'bl-btn';
    btn.setAttribute('aria-haspopup', 'listbox');
    btn.setAttribute('aria-expanded', 'false');
    btn.setAttribute('aria-label', `${title}: ${NAMES[api.lang]}`);
    btn.innerHTML = `${GLOBE}<span>${compact ? SHORT[api.lang] : NAMES[api.lang]}</span>${CHEV}`;
    const menu = document.createElement('div');
    menu.className = 'bl-menu';
    menu.setAttribute('role', 'listbox');
    menu.setAttribute('aria-label', title);
    for (const l of LANGS) {
      const o = document.createElement('button');
      o.type = 'button';
      o.className = 'bl-opt' + (l === api.lang ? ' is-on' : '');
      o.setAttribute('role', 'option');
      o.setAttribute('aria-selected', String(l === api.lang));
      o.dataset.lang = l;
      o.innerHTML = `<span class="bl-code">${SHORT[l]}</span><span class="bl-name">${NAMES[l]}</span><span class="bl-check">${l === api.lang ? CHECK : ''}</span>`;
      o.addEventListener('click', () => { closeMenu(); if (l !== api.lang) set(l); });
      menu.appendChild(o);
    }
    const opts = () => [...menu.querySelectorAll('.bl-opt')];
    btn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (openMenu && openMenu.wrap === wrap) { closeMenu(); return; }
      closeMenu();
      // у нижнего края экрана меню открывается вверх
      const r = btn.getBoundingClientRect();
      wrap.classList.toggle('is-up', r.bottom + 150 > innerHeight && r.top > 160);
      wrap.classList.toggle('is-right', r.left + 200 > innerWidth);
      wrap.classList.add('is-open');
      btn.setAttribute('aria-expanded', 'true');
      openMenu = { wrap, btn };
      const cur = menu.querySelector('.is-on') || opts()[0];
      if (cur) cur.focus({ preventScroll: true });
    });
    menu.addEventListener('keydown', (e) => {
      const list = opts(), i = list.indexOf(document.activeElement);
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp') { e.preventDefault(); list[(i + (e.key === 'ArrowDown' ? 1 : list.length - 1)) % list.length].focus(); }
      else if (e.key === 'Escape' || e.key === 'Tab') { closeMenu(); if (e.key === 'Escape') { e.stopPropagation(); btn.focus(); } }
    });
    wrap.appendChild(btn);
    wrap.appendChild(menu);
    return wrap;
  }
  function mountSwitchers(scope) {
    (scope || document).querySelectorAll('[data-lang-switch]:not([data-lang-ready])').forEach((el) => {
      el.setAttribute('data-lang-ready', '1');
      el.appendChild(switcher(el.getAttribute('data-lang-switch') === 'short'));
    });
  }

  const api = { LANGS, NAMES, LOCALE, detect, t: (s) => t(s), set, switcher, mountSwitchers, lang: 'ru', locale: 'ru-RU', _load: null };

  if (typeof module === 'object' && module.exports) {
    // тесты Node: словарь подставляется вручную
    api._load = (d) => { dict = d; pats = null; cache.clear(); done.clear(); };
    module.exports = api;
    return;
  }

  // ---------- запуск в браузере ----------
  let saved = '';
  try { saved = localStorage.getItem(KEY) || ''; } catch (e) { /* без памяти */ }
  const lang = detect(location.search, saved, navigator.languages && navigator.languages.length ? navigator.languages : [navigator.language]);
  const q = /[?&]lang=(ru|uk|en)\b/.exec(location.search);
  if (q) { try { localStorage.setItem(KEY, q[1]); } catch (e) { /* без памяти */ } }
  api.lang = lang;
  api.locale = LOCALE[lang];
  root.BlockoI18n = api;
  document.documentElement.lang = lang;

  const style = document.createElement('style');
  style.textContent = '.blocko-lang{position:relative;display:inline-flex;font-size:13px;line-height:1}.blocko-lang .bl-btn{display:inline-flex;align-items:center;gap:6px;height:32px;padding:0 10px;border-radius:10px;border:1px solid rgba(127,127,127,.28);background:transparent;color:inherit;font:inherit;font-weight:600;cursor:pointer;transition:background .15s,border-color .15s}.blocko-lang .bl-btn:hover,.blocko-lang.is-open .bl-btn{background:rgba(127,127,127,.12);border-color:rgba(127,127,127,.45)}.blocko-lang .bl-btn:focus-visible{outline:2px solid #3b82f6;outline-offset:2px}.blocko-lang .bl-chev{opacity:.6;transition:transform .15s}.blocko-lang.is-open .bl-chev{transform:rotate(180deg)}.blocko-lang .bl-menu{position:absolute;z-index:1000;top:calc(100% + 6px);left:0;min-width:190px;padding:6px;border-radius:14px;background:rgba(255,255,255,.96);color:#111827;border:1px solid rgba(17,24,39,.08);box-shadow:0 18px 40px -12px rgba(15,23,42,.35),0 2px 6px rgba(15,23,42,.08);backdrop-filter:blur(16px);-webkit-backdrop-filter:blur(16px);opacity:0;visibility:hidden;transform:translateY(-4px) scale(.98);transform-origin:top left;transition:opacity .14s,transform .14s,visibility .14s}.blocko-lang.is-up .bl-menu{top:auto;bottom:calc(100% + 6px);transform-origin:bottom left}.blocko-lang.is-right .bl-menu{left:auto;right:0}.blocko-lang.is-open .bl-menu{opacity:1;visibility:visible;transform:none}.blocko-lang .bl-opt{display:flex;align-items:center;gap:10px;width:100%;padding:9px 10px;border:0;border-radius:10px;background:transparent;color:inherit;font:inherit;font-size:14px;font-weight:500;text-align:left;cursor:pointer}.blocko-lang .bl-opt:hover,.blocko-lang .bl-opt:focus-visible{background:rgba(59,130,246,.1);outline:none}.blocko-lang .bl-opt.is-on{color:#2563eb;font-weight:600}.blocko-lang .bl-code{display:inline-flex;align-items:center;justify-content:center;width:28px;height:22px;border-radius:6px;background:rgba(127,127,127,.12);font-size:11px;font-weight:700;letter-spacing:.02em}.blocko-lang .bl-opt.is-on .bl-code{background:#2563eb;color:#fff}.blocko-lang .bl-name{flex:1}.blocko-lang .bl-check{display:inline-flex;width:16px}.dark .blocko-lang .bl-menu{background:rgba(17,24,39,.96);color:#f3f4f6;border-color:rgba(255,255,255,.1)}.dark .blocko-lang .bl-opt.is-on{color:#60a5fa}@media (prefers-reduced-motion:reduce){.blocko-lang .bl-menu,.blocko-lang .bl-chev{transition:none}}'
    + (lang === 'ru' ? '' : 'html.i18n-wait body{visibility:hidden}');
  document.head.appendChild(style);
  // меню языка закрывается кликом мимо него и клавишей Esc
  document.addEventListener('click', (e) => { if (openMenu && !openMenu.wrap.contains(e.target)) closeMenu(); });
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape') closeMenu(); });
  const ready = () => { mountSwitchers(); };

  if (lang === 'ru') {
    document.addEventListener('DOMContentLoaded', ready);
    return;
  }
  document.documentElement.classList.add('i18n-wait');
  const reveal = () => document.documentElement.classList.remove('i18n-wait');
  setTimeout(reveal, 2500); // словарь не загрузился — показываем как есть
  root.__blockoI18nDict = (d) => {
    dict = d || {};
    patchGlobals(lang);
    walk(document.documentElement);
    observe();
  };
  // словарь: синхронно, до остальных скриптов страницы
  const src = `/i18n/${lang}.js?v=${VERSION}`;
  if (document.readyState === 'loading') document.write(`<script src="${src}"><\/script>`);
  else { const s = document.createElement('script'); s.src = src; document.head.appendChild(s); }
  document.addEventListener('DOMContentLoaded', () => { walk(document.body); ready(); reveal(); });
})(typeof window !== 'undefined' ? window : globalThis);
