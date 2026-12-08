/* Вид проекта на главной: фон карточки, эффект для читаемости текста и логотип у названия.
   Хранится в поле look документа доски (облако) или локальной доски:
   look = { bg: 'https://…' | null, effect: 'dim' | 'blur' | 'gradient' | 'none', strength: 10…90, logo: 'https://…' | null }
   Менять может только владелец (правила Firestore: остальные поля доски владельцу открыты, редактору — нет).
   Требует из index.html: currentUser, db, getLocalBoards, onlineBoards, projectCardHtml, renderBoardsGrid,
   showSystemToast, BlockoBilling, lucide. */
(function (global) {
  'use strict';

  const EFFECTS = [
    { id: 'dim', icon: 'moon', label: 'Затемнение', hint: 'ровный тёмный слой' },
    { id: 'blur', icon: 'droplets', label: 'Размытие', hint: 'мягкий фон без деталей' },
    { id: 'gradient', icon: 'sunset', label: 'Градиент', hint: 'тень снизу, верх светлый' },
    { id: 'none', icon: 'image', label: 'Без эффекта', hint: 'картинка как есть' },
  ];
  const DEFAULT = { bg: null, effect: 'dim', strength: 50, logo: null };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (sel, root) => (root || document).querySelector(sel);

  /** Только https-картинки: в src не попадёт javascript:, data: и прочее */
  function safeUrl(u) {
    if (!u || typeof u !== 'string' || u.length > 2000) return null;
    try { const x = new URL(u.trim()); return x.protocol === 'https:' ? x.href : null; } catch (e) { return null; }
  }
  function normalize(look) {
    const l = look && typeof look === 'object' ? look : {};
    const effect = EFFECTS.some((e) => e.id === l.effect) ? l.effect : DEFAULT.effect;
    const n = Number(l.strength);
    const strength = Number.isFinite(n) ? Math.min(90, Math.max(10, Math.round(n / 10) * 10)) : DEFAULT.strength;
    return { bg: safeUrl(l.bg), effect, strength, logo: safeUrl(l.logo) };
  }

  /** Слои фона для карточки проекта (absolute, под контентом). Пусто, если фона нет */
  function layers(look) {
    const l = normalize(look);
    if (!l.bg) return '';
    const k = l.strength / 100;
    const blur = l.effect === 'blur' ? `filter:blur(${Math.round(4 + k * 16)}px);transform:scale(1.15);` : '';
    let overlay = '';
    if (l.effect === 'dim') overlay = `background:rgba(3,7,18,${k.toFixed(2)})`;
    else if (l.effect === 'blur') overlay = `background:rgba(3,7,18,${(0.15 + k * 0.35).toFixed(2)})`;
    else if (l.effect === 'gradient') overlay = `background:linear-gradient(to top,rgba(3,7,18,${Math.min(0.95, 0.35 + k).toFixed(2)}) 0%,rgba(3,7,18,${(k * 0.6).toFixed(2)}) 55%,rgba(3,7,18,${(k * 0.25).toFixed(2)}) 100%)`;
    return `<span class="pc-bg" aria-hidden="true"><img src="${esc(l.bg)}" alt="" loading="lazy" decoding="async" referrerpolicy="no-referrer" style="${blur}" onerror="this.parentNode.remove()">${overlay ? `<span style="${overlay}"></span>` : ''}</span>`;
  }

  /** Логотип перед названием, чуть выше строки текста */
  function logo(look) {
    const l = normalize(look);
    return l.logo ? `<img src="${esc(l.logo)}" alt="" class="pc-logo" loading="lazy" referrerpolicy="no-referrer" onerror="this.remove()">` : '';
  }
  const hasBg = (look) => !!normalize(look).bg;

  // Стили карточки с фоном: текст белый поверх любого фона (перебивают цвета Tailwind)
  const css = document.createElement('style');
  css.textContent = `
    .pc-bg{position:absolute;inset:0;overflow:hidden;border-radius:inherit;pointer-events:none;z-index:0}
    .pc-bg img{width:100%;height:100%;object-fit:cover;display:block}
    .pc-bg span{position:absolute;inset:0}
    .project-card.pc-onimg>*:not(.pc-bg){position:relative;z-index:1}
    .project-card.pc-onimg{border-color:rgba(255,255,255,.08)!important;background:#0b0f19!important}
    .project-card.pc-onimg h3{color:#fff!important;text-shadow:0 1px 12px rgba(0,0,0,.35)}
    .project-card.pc-onimg p,.project-card.pc-onimg .text-gray-400,.project-card.pc-onimg .text-gray-500{color:rgba(255,255,255,.78)!important}
    .project-card.pc-onimg .text-emerald-600{color:#6ee7b7!important}
    .project-card.pc-onimg .project-gear button{color:rgba(255,255,255,.85)!important;background:rgba(0,0,0,.25);backdrop-filter:blur(6px)}
    .project-card.pc-onimg .project-gear button:hover{background:rgba(0,0,0,.45)}
    .project-card.pc-onimg .pc-track{background:rgba(255,255,255,.18)!important}
    .pc-logo{width:1.85rem;height:1.85rem;border-radius:.55rem;object-fit:cover;flex:none;background:rgba(255,255,255,.9);box-shadow:0 1px 3px rgba(0,0,0,.15)}
    .pl-range{-webkit-appearance:none;appearance:none;height:6px;border-radius:999px;background:linear-gradient(to right,#3b82f6 var(--p),rgba(148,163,184,.25) var(--p));outline:none}
    .pl-range::-webkit-slider-thumb{-webkit-appearance:none;width:18px;height:18px;border-radius:50%;background:#fff;border:3px solid #3b82f6;box-shadow:0 1px 4px rgba(0,0,0,.3);cursor:pointer}
    .pl-range::-moz-range-thumb{width:14px;height:14px;border-radius:50%;background:#fff;border:3px solid #3b82f6;cursor:pointer}
  `;
  document.head.appendChild(css);

  // ---------- окно «Вид» ----------
  let state = null; // { id, board, draft, wrap }

  const me = () => (typeof currentUser !== 'undefined' ? currentUser : null);
  const cloudBoards = () => (typeof onlineBoards !== 'undefined' && Array.isArray(onlineBoards) ? onlineBoards : []);
  function findBoard(id) {
    if (String(id).startsWith('local_')) return getLocalBoards()[id] ? { id, ...getLocalBoards()[id] } : null;
    return cloudBoards().find((b) => b.id === id) || null;
  }
  const isOwner = (b) => !!b && (String(b.id).startsWith('local_') || (me() && b.owner === me().id));
  const toast = (t, d, ok = true) => typeof showSystemToast === 'function' && showSystemToast(t, d, ok ? 'check-circle' : 'alert-circle', ok ? 'text-green-500' : 'text-red-500', ok ? 'bg-green-50 dark:bg-green-900/30' : 'bg-red-50 dark:bg-red-900/30');

  function slot(kind) {
    const d = state.draft;
    const url = kind === 'bg' ? d.bg : d.logo;
    const title = kind === 'bg' ? 'Фон карточки' : 'Логотип';
    const tip = kind === 'bg' ? 'Горизонтальная картинка от 800 px' : 'Квадрат, лучше PNG';
    const thumb = url
      ? `<img src="${esc(url)}" alt="" class="w-full h-full object-cover" referrerpolicy="no-referrer">`
      : `<i data-lucide="${kind === 'bg' ? 'image-plus' : 'badge-plus'}" class="w-5 h-5"></i>`;
    return `<div class="flex items-center gap-3 p-3 rounded-2xl bg-gray-50 dark:bg-white/[0.03] border border-gray-200 dark:border-white/[0.06]">
      <label class="relative ${kind === 'bg' ? 'w-20 h-14' : 'w-14 h-14'} rounded-xl overflow-hidden flex-none flex items-center justify-center bg-white dark:bg-gray-800 text-gray-400 border border-dashed border-gray-300 dark:border-gray-700 cursor-pointer hover:border-blue-400 transition-colors" title="Загрузить файл">
        ${thumb}<input type="file" accept="image/*" class="hidden" data-file="${kind}">
      </label>
      <div class="min-w-0 flex-1">
        <div class="flex items-center justify-between gap-2"><b class="text-sm text-gray-900 dark:text-white">${title}</b>
          ${url ? `<button type="button" data-clear="${kind}" class="text-[11px] font-semibold text-gray-400 hover:text-red-500 transition-colors">Убрать</button>` : `<span class="text-[11px] text-gray-400">${tip}</span>`}</div>
        <div class="mt-1.5 flex gap-1.5">
          <input type="url" data-url="${kind}" value="${esc(url || '')}" placeholder="Ссылка https://… или нажмите на квадрат" class="min-w-0 flex-1 px-3 py-2 rounded-lg bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-700 text-xs outline-none focus:ring-2 focus:ring-blue-500/40 focus:border-blue-500 dark:text-white">
        </div>
      </div>
    </div>`;
  }

  function effectsHtml() {
    const d = state.draft;
    const off = !d.bg;
    return `<div class="grid grid-cols-2 sm:grid-cols-4 gap-2 ${off ? 'opacity-40 pointer-events-none' : ''}">${EFFECTS.map((e) => {
      const on = d.effect === e.id;
      return `<button type="button" data-effect="${e.id}" aria-pressed="${on}" class="text-left p-3 rounded-2xl border-2 transition-all ${on ? 'border-blue-500 bg-blue-50 dark:bg-blue-500/10' : 'border-gray-200 dark:border-white/[0.06] hover:border-gray-300 dark:hover:border-white/20'}">
        <i data-lucide="${e.icon}" class="w-4 h-4 ${on ? 'text-blue-600 dark:text-blue-400' : 'text-gray-400'}"></i>
        <b class="block mt-2 text-xs text-gray-900 dark:text-white">${e.label}</b>
        <span class="block text-[10px] leading-tight text-gray-400 mt-0.5">${e.hint}</span></button>`;
    }).join('')}</div>
    <div class="mt-4 flex items-center gap-3 ${off || d.effect === 'none' ? 'opacity-40 pointer-events-none' : ''}">
      <span class="text-xs font-semibold text-gray-500 dark:text-gray-400 w-12">Сила</span>
      <input type="range" min="10" max="90" step="10" value="${d.strength}" data-strength class="pl-range flex-1" style="--p:${(d.strength - 10) / 0.8}%" aria-label="Сила эффекта">
      <span class="text-xs font-bold tabular-nums text-gray-900 dark:text-white w-10 text-right" data-strength-val>${d.strength}%</span>
    </div>`;
  }

  function previewHtml() {
    const b = { ...state.board, look: state.draft };
    const html = typeof projectCardHtml === 'function' ? projectCardHtml(b, { preview: true }) : '';
    return `<div class="pointer-events-none select-none" inert>${html}</div>`;
  }

  function render(part) {
    const w = state.wrap;
    if (!part || part === 'preview') { $('[data-preview]', w).innerHTML = previewHtml(); }
    if (!part || part === 'controls') {
      $('[data-slots]', w).innerHTML = slot('bg') + slot('logo');
      $('[data-effects]', w).innerHTML = effectsHtml();
    }
    if (global.lucide) lucide.createIcons({ root: w });
  }

  async function uploadInto(kind, file) {
    if (!file || !/^image\//.test(file.type)) return toast('Нужна картинка', 'Выберите файл PNG, JPG, WEBP или GIF.', false);
    const isLocal = String(state.id).startsWith('local_');
    const label = $(`[data-file="${kind}"]`, state.wrap).parentNode;
    label.classList.add('animate-pulse');
    try {
      const up = await BlockoBilling.uploadImage(file, isLocal ? { kind: 'personal' } : { kind: 'cover', boardId: state.id });
      if (!state) return;
      state.draft[kind] = safeUrl(up && up.url);
      if (!state.draft[kind]) throw new Error('bad url');
      render();
    } catch (e) {
      if (!e || !e.handled) toast('Не удалось загрузить', (e && e.message && e.message.length < 120) ? e.message : 'Попробуйте ещё раз или вставьте ссылку.', false);
      label.classList.remove('animate-pulse');
    }
  }

  async function save() {
    const btn = $('[data-save]', state.wrap);
    const look = normalize(state.draft);
    const empty = !look.bg && !look.logo;
    btn.disabled = true;
    try {
      if (String(state.id).startsWith('local_')) {
        const all = getLocalBoards();
        if (!all[state.id]) throw new Error('Проект не найден на этом устройстве.');
        if (empty) delete all[state.id].look; else all[state.id].look = look;
        localStorage.setItem('blocko_local_boards', JSON.stringify(all));
      } else {
        await db.collection('boards').doc(state.id).update({ look: empty ? firebase.firestore.FieldValue.delete() : look, updatedAt: Date.now() });
        const b = cloudBoards().find((x) => x.id === state.id);
        if (b) { if (empty) delete b.look; else b.look = look; }
      }
      close();
      if (typeof renderBoardsGrid === 'function') renderBoardsGrid();
      toast('Вид сохранён', empty ? 'Карточка снова в обычном стиле.' : 'Так проект теперь выглядит на главной.');
    } catch (e) {
      btn.disabled = false;
      const msg = e && e.code === 'permission-denied' ? 'Менять вид может только владелец проекта. Если проект в режиме «только чтение», сначала продлите тариф.' : 'Проверьте интернет и попробуйте ещё раз.';
      toast('Не сохранилось', msg, false);
    }
  }

  function close() {
    if (!state) return;
    const w = state.wrap;
    w.classList.add('opacity-0');
    $('[data-box]', w).classList.add('scale-95');
    document.removeEventListener('keydown', onKey);
    state = null;
    setTimeout(() => w.remove(), 200);
  }
  function onKey(e) { if (e.key === 'Escape') close(); }

  function open(id) {
    const board = findBoard(id);
    if (!board) return;
    if (!isOwner(board)) return toast('Только для владельца', 'Вид проекта меняет его владелец.', false);
    if (state) close();
    const wrap = document.createElement('div');
    wrap.className = 'fixed inset-0 z-[300] flex items-end sm:items-center justify-center bg-gray-950/70 backdrop-blur-md px-0 sm:px-4 opacity-0 transition-opacity duration-200';
    wrap.innerHTML = `
      <div data-box role="dialog" aria-modal="true" aria-labelledby="plTitle" class="w-full sm:max-w-xl bg-white dark:bg-[#0d1117] border border-gray-200 dark:border-white/[0.08] rounded-t-[2rem] sm:rounded-[2rem] shadow-2xl max-h-[94vh] flex flex-col overflow-hidden scale-95 transition-transform duration-200">
        <div class="relative px-6 pt-6 pb-5 bg-gradient-to-b from-blue-50/80 to-transparent dark:from-blue-500/[0.07] dark:to-transparent">
          <div class="flex items-start gap-3">
            <span class="w-10 h-10 rounded-xl bg-blue-600 text-white flex items-center justify-center flex-none shadow-lg shadow-blue-600/30"><i data-lucide="pencil" class="w-4 h-4"></i></span>
            <div class="min-w-0 flex-1">
              <h2 id="plTitle" class="text-lg font-extrabold tracking-tight text-gray-900 dark:text-white">Вид проекта</h2>
              <p class="text-xs text-gray-500 dark:text-gray-400 truncate">${esc(board.title || 'Без названия')} · видят все участники на главной</p>
            </div>
            <button type="button" data-close class="w-9 h-9 -mr-1 rounded-xl flex items-center justify-center text-gray-400 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/10 transition-colors" aria-label="Закрыть"><i data-lucide="x" class="w-5 h-5"></i></button>
          </div>
          <div data-preview class="mt-5 max-w-sm mx-auto"></div>
        </div>
        <div class="px-6 pb-6 overflow-y-auto hide-scroll space-y-6">
          <section><h3 class="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2.5">Картинки</h3><div data-slots class="space-y-2"></div></section>
          <section><h3 class="text-[10px] font-black uppercase tracking-widest text-gray-400 mb-2.5">Чтобы текст читался</h3><div data-effects></div></section>
        </div>
        <div class="px-6 py-4 border-t border-gray-100 dark:border-white/[0.06] flex items-center gap-2 bg-gray-50/60 dark:bg-white/[0.02]">
          <button type="button" data-reset class="px-3 py-2.5 rounded-xl text-xs font-semibold text-gray-500 hover:text-gray-900 dark:hover:text-white hover:bg-gray-100 dark:hover:bg-white/5 transition-colors">Сбросить</button>
          <span class="flex-1"></span>
          <button type="button" data-close class="px-4 py-2.5 rounded-xl text-sm font-semibold text-gray-600 dark:text-gray-300 hover:bg-gray-100 dark:hover:bg-white/5 transition-colors">Отмена</button>
          <button type="button" data-save class="px-5 py-2.5 rounded-xl text-sm font-bold bg-blue-600 hover:bg-blue-500 text-white shadow-lg shadow-blue-600/25 active:scale-95 transition-all disabled:opacity-50">Сохранить</button>
        </div>
      </div>`;
    document.body.appendChild(wrap);
    state = { id, board, wrap, draft: { ...DEFAULT, ...normalize(board.look) } };
    render();

    wrap.addEventListener('click', (e) => {
      if (e.target === wrap || e.target.closest('[data-close]')) return close();
      const ef = e.target.closest('[data-effect]');
      if (ef) { state.draft.effect = ef.dataset.effect; render(); return; }
      const cl = e.target.closest('[data-clear]');
      if (cl) { state.draft[cl.dataset.clear] = null; render(); return; }
      if (e.target.closest('[data-reset]')) { state.draft = { ...DEFAULT }; render(); return; }
      if (e.target.closest('[data-save]')) save();
    });
    wrap.addEventListener('change', (e) => {
      const f = e.target.closest('[data-file]');
      if (f && f.files && f.files[0]) uploadInto(f.dataset.file, f.files[0]);
      const u = e.target.closest('[data-url]');
      if (u) {
        const v = u.value.trim();
        const ok = safeUrl(v);
        if (v && !ok) { u.classList.add('border-red-400'); toast('Нужна ссылка https://', 'Вставьте прямую ссылку на картинку.', false); return; }
        state.draft[u.dataset.url] = ok;
        render();
      }
    });
    wrap.addEventListener('input', (e) => {
      if (!e.target.matches('[data-strength]')) return;
      state.draft.strength = Number(e.target.value);
      e.target.style.setProperty('--p', (state.draft.strength - 10) / 0.8 + '%');
      $('[data-strength-val]', wrap).textContent = state.draft.strength + '%';
      render('preview');
    });
    document.addEventListener('keydown', onKey);
    requestAnimationFrame(() => { wrap.classList.remove('opacity-0'); $('[data-box]', wrap).classList.remove('scale-95'); });
  }

  global.BlockoProjectLook = { open, close, layers, logo, hasBg, normalize, safeUrl };
})(window);
