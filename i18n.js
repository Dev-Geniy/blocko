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
  const VERSION = '1';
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
  function switcher(compact) {
    const wrap = document.createElement('label');
    wrap.className = 'blocko-lang';
    wrap.setAttribute('translate', 'no');
    wrap.title = { ru: 'Язык', uk: 'Мова', en: 'Language' }[api.lang];
    const sel = document.createElement('select');
    sel.setAttribute('aria-label', wrap.title);
    for (const l of LANGS) { const o = document.createElement('option'); o.value = l; o.textContent = compact ? SHORT[l] : NAMES[l]; sel.appendChild(o); }
    sel.value = api.lang;
    sel.addEventListener('change', () => set(sel.value));
    wrap.innerHTML = '<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="10"/><path d="M2 12h20"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>';
    wrap.appendChild(sel);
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
  style.textContent = '.blocko-lang{display:inline-flex;align-items:center;gap:6px;font-size:13px;color:inherit;cursor:pointer}.blocko-lang select{background:transparent;color:inherit;border:1px solid rgba(127,127,127,.35);border-radius:8px;padding:3px 6px;font:inherit;cursor:pointer}.blocko-lang option{color:#111}'
    + (lang === 'ru' ? '' : 'html.i18n-wait body{visibility:hidden}');
  document.head.appendChild(style);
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
