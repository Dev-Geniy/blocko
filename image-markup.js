// =====================================================================
// Отметки на картинке (ROADMAP 62): в полноэкранном просмотре картинки из карточки
// кнопка «Карандаш» — обвести, подчеркнуть, отметить маркером или нарисовать от руки.
// Снизу поле «Что отмечено» и «Отправить»: картинка с отметками загружается как файл
// и появляется в комментариях карточки вместе с текстом. Из комментария её можно открыть
// и отметить снова.
// Зависит от board.html: openFullscreenImage, postContentComment, activeContentView,
// BOARD_ID, isLocalBoard, showSystemToast, BlockoBilling, lucide.
// =====================================================================
(function (global) {
  'use strict';

  const TOOLS = [
    { id: 'pen', icon: 'pencil', label: 'Карандаш' },
    { id: 'circle', icon: 'circle', label: 'Обвести' },
    { id: 'line', icon: 'minus', label: 'Подчеркнуть' },
    { id: 'marker', icon: 'highlighter', label: 'Маркер' },
  ];
  const COLORS = ['#ef4444', '#f59e0b', '#22c55e', '#3b82f6', '#ffffff'];
  // Толщина — доля короткой стороны картинки, чтобы отметки выглядели одинаково на любом экране
  const WIDTHS = [{ id: 's', v: 0.004, px: 3 }, { id: 'm', v: 0.008, px: 6 }, { id: 'l', v: 0.016, px: 10 }];
  const MAX_SIDE = 2000;

  const st = { active: false, tool: 'pen', color: COLORS[0], width: WIDTHS[1].v, strokes: [], drawing: null, sending: false, ro: null };

  const $ = (id) => document.getElementById(id);
  const toast = (title, text, icon, color, bg) => { if (typeof showSystemToast === 'function') showSystemToast(title, text, icon, color, bg); };

  // ---------- рисование ----------
  function drawStroke(ctx, s, w, h) {
    const lw = Math.max(1, s.width * Math.min(w, h));
    const pts = s.points.map(([x, y]) => [x * w, y * h]);
    if (!pts.length) return;
    ctx.save();
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.strokeStyle = s.color;
    ctx.lineWidth = s.tool === 'marker' ? lw * 3 : lw;
    if (s.tool === 'marker') ctx.globalAlpha = 0.35;
    ctx.beginPath();
    if (s.tool === 'circle') {
      const [a, b] = [pts[0], pts[pts.length - 1]];
      const cx = (a[0] + b[0]) / 2, cy = (a[1] + b[1]) / 2;
      const rx = Math.max(1, Math.abs(b[0] - a[0]) / 2), ry = Math.max(1, Math.abs(b[1] - a[1]) / 2);
      ctx.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    } else if (s.tool === 'line') {
      ctx.moveTo(pts[0][0], pts[0][1]);
      ctx.lineTo(pts[pts.length - 1][0], pts[pts.length - 1][1]);
    } else {
      ctx.moveTo(pts[0][0], pts[0][1]);
      if (pts.length === 1) ctx.lineTo(pts[0][0] + 0.01, pts[0][1]);
      for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]);
    }
    ctx.stroke();
    ctx.restore();
  }

  function redraw() {
    const c = $('fsMarkCanvas');
    if (!c) return;
    const ctx = c.getContext('2d');
    const dpr = global.devicePixelRatio || 1;
    const w = c.width / dpr, h = c.height / dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, w, h);
    st.strokes.forEach((s) => drawStroke(ctx, s, w, h));
    if (st.drawing) drawStroke(ctx, st.drawing, w, h);
    updateButtons();
  }

  function fitCanvas() {
    const c = $('fsMarkCanvas'), img = $('fullscreenImageSrc'), stage = $('fsStage');
    if (!c || !img) return;
    // Панель стоит под картинкой: картинка занимает только оставшееся место
    if (stage && st.active) {
      const cs = getComputedStyle(stage);
      const room = stage.clientHeight - parseFloat(cs.paddingTop) - parseFloat(cs.paddingBottom);
      const px = Math.max(120, Math.floor(room)) + 'px';
      if (img.style.maxHeight !== px) img.style.maxHeight = px;
    }
    const r = img.getBoundingClientRect();
    const dpr = global.devicePixelRatio || 1;
    c.width = Math.max(1, Math.round(r.width * dpr));
    c.height = Math.max(1, Math.round(r.height * dpr));
    redraw();
  }

  function pointFrom(e) {
    const r = $('fsMarkCanvas').getBoundingClientRect();
    return [Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))];
  }

  function onDown(e) {
    if (!st.active || st.sending) return;
    e.preventDefault();
    e.currentTarget.setPointerCapture(e.pointerId);
    st.drawing = { tool: st.tool, color: st.color, width: st.width, points: [pointFrom(e)] };
    redraw();
  }
  function onMove(e) {
    if (!st.drawing) return;
    e.preventDefault();
    const p = pointFrom(e);
    if (st.drawing.tool === 'pen' || st.drawing.tool === 'marker') st.drawing.points.push(p);
    else st.drawing.points[1] = p;
    redraw();
  }
  function onUp() {
    if (!st.drawing) return;
    const s = st.drawing;
    st.drawing = null;
    const [a, b] = [s.points[0], s.points[s.points.length - 1]];
    const tiny = s.tool !== 'pen' && s.tool !== 'marker' && Math.hypot(b[0] - a[0], b[1] - a[1]) < 0.01;
    if (!tiny) st.strokes.push(s);
    redraw();
  }

  // ---------- панель ----------
  function panelHtml() {
    const btn = 'h-10 min-w-10 px-2.5 inline-flex items-center justify-center gap-1.5 rounded-xl text-sm font-semibold transition-colors';
    return `
      <div class="mx-auto w-full max-w-2xl bg-gray-900/90 border border-white/10 rounded-2xl p-3 shadow-2xl backdrop-blur text-white">
        <div class="flex flex-wrap items-center gap-2">
          <div class="flex items-center gap-1" role="group" aria-label="Инструмент">
            ${TOOLS.map((t) => `<button type="button" data-mk-tool="${t.id}" class="${btn} hover:bg-white/10" title="${t.label}" aria-label="${t.label}"><i data-lucide="${t.icon}" class="w-4 h-4 pointer-events-none"></i><span class="hidden md:inline">${t.label}</span></button>`).join('')}
          </div>
          <span class="w-px h-6 bg-white/15"></span>
          <div class="flex items-center gap-1.5" role="group" aria-label="Цвет">
            ${COLORS.map((c) => `<button type="button" data-mk-color="${c}" class="w-7 h-7 rounded-full border-2 border-transparent" style="background:${c}" title="Цвет" aria-label="Цвет ${c}"></button>`).join('')}
          </div>
          <span class="w-px h-6 bg-white/15"></span>
          <div class="flex items-center gap-1" role="group" aria-label="Толщина">
            ${WIDTHS.map((w) => `<button type="button" data-mk-width="${w.v}" class="${btn} hover:bg-white/10" title="Толщина" aria-label="Толщина ${w.id}"><span class="block rounded-full bg-white" style="width:${w.px + 4}px;height:${w.px}px"></span></button>`).join('')}
          </div>
          <div class="flex items-center gap-1 ml-auto">
            <button type="button" data-mk-act="undo" class="${btn} hover:bg-white/10 disabled:opacity-40" title="Отменить (Ctrl+Z)" aria-label="Отменить"><i data-lucide="undo-2" class="w-4 h-4 pointer-events-none"></i></button>
            <button type="button" data-mk-act="clear" class="${btn} hover:bg-white/10 disabled:opacity-40" title="Очистить" aria-label="Очистить"><i data-lucide="eraser" class="w-4 h-4 pointer-events-none"></i><span class="hidden sm:inline">Очистить</span></button>
          </div>
        </div>
        <div class="mt-3 flex items-center gap-2">
          <input id="fsMarkText" maxlength="1000" placeholder="Что отмечено" class="flex-1 min-w-0 h-11 px-4 rounded-xl bg-white/10 border border-white/15 outline-none focus:border-blue-400 text-sm text-white placeholder-white/50" />
          <button type="button" data-mk-act="cancel" class="${btn} h-11 px-4 bg-white/10 hover:bg-white/20">Отмена</button>
          <button type="button" data-mk-act="send" class="${btn} h-11 px-4 bg-blue-600 hover:bg-blue-500 disabled:opacity-50"><i data-lucide="send" class="w-4 h-4 pointer-events-none"></i><span>Отправить</span></button>
        </div>
      </div>`;
  }

  function updateButtons() {
    const panel = $('fsMarkPanel');
    if (!panel || !st.active) return;
    panel.querySelectorAll('[data-mk-tool]').forEach((b) => {
      const on = b.dataset.mkTool === st.tool;
      b.classList.toggle('bg-white/20', on);
      b.setAttribute('aria-pressed', String(on));
    });
    panel.querySelectorAll('[data-mk-color]').forEach((b) => {
      const on = b.dataset.mkColor === st.color;
      b.style.borderColor = on ? '#fff' : 'transparent';
      b.style.boxShadow = on ? '0 0 0 2px rgba(59,130,246,.9)' : 'none';
      b.setAttribute('aria-pressed', String(on));
    });
    panel.querySelectorAll('[data-mk-width]').forEach((b) => {
      const on = Number(b.dataset.mkWidth) === st.width;
      b.classList.toggle('bg-white/20', on);
      b.setAttribute('aria-pressed', String(on));
    });
    const empty = !st.strokes.length;
    panel.querySelector('[data-mk-act="undo"]').disabled = empty || st.sending;
    panel.querySelector('[data-mk-act="clear"]').disabled = empty || st.sending;
    const send = panel.querySelector('[data-mk-act="send"]');
    send.disabled = empty || st.sending;
    send.querySelector('span').textContent = st.sending ? 'Отправляем…' : 'Отправить';
  }

  function onPanelClick(e) {
    const t = e.target.closest('button');
    if (!t || st.sending) return;
    if (t.dataset.mkTool) st.tool = t.dataset.mkTool;
    else if (t.dataset.mkColor) st.color = t.dataset.mkColor;
    else if (t.dataset.mkWidth) st.width = Number(t.dataset.mkWidth);
    else if (t.dataset.mkAct === 'undo') st.strokes.pop();
    else if (t.dataset.mkAct === 'clear') st.strokes = [];
    else if (t.dataset.mkAct === 'cancel') return stop();
    else if (t.dataset.mkAct === 'send') return send();
    redraw();
  }

  function onKey(e) {
    if (!st.active) return;
    if ((e.ctrlKey || e.metaKey) && (e.key === 'z' || e.key === 'я') && document.activeElement !== $('fsMarkText')) {
      e.preventDefault();
      st.strokes.pop();
      redraw();
    }
    if (e.key === 'Enter' && document.activeElement === $('fsMarkText')) { e.preventDefault(); send(); }
  }

  // ---------- сохранение ----------
  async function loadForCanvas(url) {
    // Через fetch: картинка из хранилища должна прийти с заголовком CORS, иначе холст нельзя сохранить
    const res = await fetch(url, { mode: 'cors', credentials: 'omit', cache: 'no-store' });
    if (!res.ok) throw new Error('fetch ' + res.status);
    const blob = await res.blob();
    if (global.createImageBitmap) return createImageBitmap(blob);
    return new Promise((resolve, reject) => {
      const img = new Image();
      img.onload = () => resolve(img);
      img.onerror = reject;
      img.src = URL.createObjectURL(blob);
    });
  }

  async function render(url) {
    const src = await loadForCanvas(url);
    const sw = src.width, sh = src.height;
    const k = Math.min(1, MAX_SIDE / Math.max(sw, sh));
    const w = Math.round(sw * k), h = Math.round(sh * k);
    const c = document.createElement('canvas');
    c.width = w; c.height = h;
    const ctx = c.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, w, h);
    ctx.drawImage(src, 0, 0, w, h);
    st.strokes.forEach((s) => drawStroke(ctx, s, w, h));
    const blob = await new Promise((resolve) => c.toBlob(resolve, 'image/jpeg', 0.88));
    if (!blob) throw new Error('canvas');
    return new File([blob], `otmetki-${Date.now()}.jpg`, { type: 'image/jpeg', lastModified: Date.now() });
  }

  async function send() {
    if (st.sending || !st.strokes.length) return;
    if (!navigator.onLine) return toast('Нет интернета', 'Отметки отправятся, когда появится связь. Не закрывайте окно.', 'wifi-off', 'text-amber-500', 'bg-amber-50');
    const url = $('fullscreenImageSrc').src;
    const text = ($('fsMarkText').value || '').trim();
    st.sending = true;
    updateButtons();
    let file;
    try {
      file = await render(url);
    } catch (e) {
      st.sending = false;
      updateButtons();
      return toast('Не получилось', 'Хранилище не разрешает сохранить эту картинку с отметками. Сделайте снимок экрана и прикрепите его.', 'alert-triangle', 'text-amber-500', 'bg-amber-50');
    }
    try {
      const local = typeof isLocalBoard !== 'undefined' && isLocalBoard;
      const up = await BlockoBilling.uploadImage(file, local ? { kind: 'personal' } : { kind: 'chat-image', boardId: BOARD_ID });
      const ok = postContentComment({ text: text || 'Отметки на картинке', image: up.url });
      st.sending = false;
      if (!ok) return toast('Не получилось', 'Карточка закрыта. Откройте её и отправьте отметки снова.', 'alert-triangle', 'text-amber-500', 'bg-amber-50');
      toast('Отправлено', 'Картинка с отметками — в комментариях карточки', 'check-circle-2', 'text-green-500', 'bg-green-50');
      if (typeof closeFullscreenImage === 'function') closeFullscreenImage(); else stop();
    } catch (e) {
      st.sending = false;
      updateButtons();
      if (e && e.handled) return;
      toast('Не получилось', (e && e.message) || 'Не удалось загрузить картинку. Попробуйте ещё раз.', 'x-circle', 'text-red-500', 'bg-red-50');
    }
  }

  // ---------- вход и выход ----------
  function start() {
    if (st.active) return;
    const c = $('fsMarkCanvas'), panel = $('fsMarkPanel'), img = $('fullscreenImageSrc'), overlay = $('fullscreenImageOverlay');
    if (!c || !panel || !img || !img.src) return;
    st.active = true;
    st.strokes = [];
    st.drawing = null;
    st.sending = false;
    panel.innerHTML = panelHtml();
    panel.classList.remove('hidden');
    panel.onclick = onPanelClick;
    overlay.classList.remove('cursor-zoom-out');
    $('fsMarkBtn').classList.add('hidden');
    c.classList.remove('hidden');
    c.onpointerdown = onDown;
    c.onpointermove = onMove;
    c.onpointerup = onUp;
    c.onpointercancel = onUp;
    if (global.ResizeObserver) {
      st.ro = new ResizeObserver(() => requestAnimationFrame(fitCanvas));
      st.ro.observe(img);
      st.ro.observe($('fsStage'));
      st.ro.observe(panel);
    }
    global.addEventListener('resize', fitCanvas);
    document.addEventListener('keydown', onKey);
    if (global.lucide) lucide.createIcons({ root: panel });
    requestAnimationFrame(fitCanvas);
    updateButtons();
  }

  function stop() {
    if (!st.active) return;
    st.active = false;
    st.strokes = [];
    st.drawing = null;
    st.sending = false;
    const c = $('fsMarkCanvas'), panel = $('fsMarkPanel'), img = $('fullscreenImageSrc'), overlay = $('fullscreenImageOverlay');
    if (st.ro) { st.ro.disconnect(); st.ro = null; }
    global.removeEventListener('resize', fitCanvas);
    document.removeEventListener('keydown', onKey);
    if (c) { c.classList.add('hidden'); c.onpointerdown = c.onpointermove = c.onpointerup = c.onpointercancel = null; }
    if (panel) { panel.classList.add('hidden'); panel.innerHTML = ''; panel.onclick = null; }
    if (img) img.style.maxHeight = '';
    if (overlay) overlay.classList.add('cursor-zoom-out');
    const btn = $('fsMarkBtn');
    if (btn && overlay && !overlay.classList.contains('hidden') && typeof activeContentView !== 'undefined' && activeContentView) btn.classList.remove('hidden');
  }

  global.BlockoMarkup = { start, stop, active: () => st.active };
})(window);
