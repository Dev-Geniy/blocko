// =====================================================================
// Blocko — объекты доски: голосовые, опросы, таблицы, таймеры, быстрые списки, закладки.
// Карточка в колонке (BO.card), окно просмотра (BO.view), запись голоса (BO.recorder),
// единый плеер, живые таймеры. Подключается после основного скрипта board.html и
// пользуется его глобальными columns / boardData / currentUser / dispatchCardUpdate.
// =====================================================================
(function () {
  'use strict';

  const SVG = {
    play: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M8 5.14v13.72a1 1 0 0 0 1.5.86l11-6.86a1 1 0 0 0 0-1.72l-11-6.86A1 1 0 0 0 8 5.14Z" fill="currentColor"/></svg>',
    pause: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="5" width="4" height="14" rx="1.2" fill="currentColor"/><rect x="14" y="5" width="4" height="14" rx="1.2" fill="currentColor"/></svg>',
    check: '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="m5 12.5 4.2 4.2L19 7" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    mic: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="9" y="3" width="6" height="11" rx="3" fill="currentColor"/><path d="M5.5 11a6.5 6.5 0 0 0 13 0M12 17.5V21" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
    stop: '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="6" y="6" width="12" height="12" rx="2.5" fill="currentColor"/></svg>',
  };
  const icon = (name, cls = 'w-3.5 h-3.5') => `<i data-lucide="${name}" class="${cls} pointer-events-none"></i>`;
  const KINDS = {
    audio: ['mic', 'Голосовое', '#10b981'],
    poll: ['bar-chart-3', 'Опрос', '#8b5cf6'],
    table: ['table', 'Таблица', '#3b82f6'],
    timer: ['timer', 'Таймер', '#f43f5e'],
    todo: ['list-checks', 'Список', '#06b6d4'],
    link: ['link', 'Закладка', '#64748b'],
  };
  const plural = (n, a, b, c) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? b : c; };
  const fmtDur = (s) => { s = Math.max(0, Math.round(Number(s) || 0)); return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; };
  const pad = (n) => String(n).padStart(2, '0');
  const hash = (str) => { let h = 2166136261; for (const ch of String(str)) { h ^= ch.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };

  function findCard(cardId) {
    for (const col of (typeof columns !== 'undefined' ? columns : [])) {
      const card = (col.cards || []).find((c) => String(c.id) === String(cardId));
      if (card) return { col, card };
    }
    return { col: null, card: null };
  }
  const me = () => (typeof currentUser !== 'undefined' && currentUser && currentUser.id) || '';
  const users = () => (typeof boardData !== 'undefined' && boardData && boardData.users) || {};
  const canEdit = () => {
    if (typeof isLocalBoard !== 'undefined' && isLocalBoard) return true;
    const u = users()[me()];
    return !(u && u.role === 'viewer');
  };
  const update = (card, col, patch) => { Object.assign(card, patch); return dispatchCardUpdate(card.id, col.id, patch); };
  const toast = (t, m, ic = 'info', c = 'text-blue-500', bg = 'bg-blue-50') => (typeof showSystemToast === 'function' ? showSystemToast(t, m, ic, c, bg) : null);

  function shell(c, ctx, inner, opts = {}) {
    const k = KINDS[c.type];
    const del = ctx.isViewer ? '' : `<button data-action="deleteCard" data-type="${esc(opts.delLabel || 'объект')}" data-col="${esc(ctx.colId)}" data-card="${esc(c.id)}" class="bo-del" aria-label="Удалить">${icon('trash-2')}</button>`;
    const foot = (ctx.comments || ctx.avatar || opts.foot) ? `<div class="bo-foot">${opts.foot || ''}<span class="flex-1"></span>${ctx.comments || ''}${ctx.avatar || ''}</div>` : '';
    return `<div data-id="${esc(c.id)}" data-action="viewCard" data-col="${esc(ctx.colId)}" data-card="${esc(c.id)}" class="card-item bo-card group" style="--k:${k[2]}">
      ${del}
      <div class="bo-kind">${icon(k[0], 'w-3 h-3')}<span>${k[1]}</span>${opts.badge || ''}</div>
      ${opts.noTitle ? '' : `<div class="bo-title">${ctx.title}</div>`}
      ${inner}
      ${foot}
    </div>`;
  }

  // ------------------------------------------------------------------
  // Голосовые: компактный плеер с волной, перемотка касанием, скорость
  // ------------------------------------------------------------------
  const BARS = 36;
  function waveOf(c) {
    let w = Array.isArray(c.wave) && c.wave.length ? c.wave.map((v) => Math.max(0, Math.min(100, Number(v) || 0)) / 100) : null;
    if (!w) {
      let h = hash(c.id || c.title);
      w = Array.from({ length: BARS }, (_, i) => { h = Math.imul(h ^ (h >>> 13), 1274126177) >>> 0; const env = Math.sin(Math.PI * (i + 0.5) / BARS) * 0.5 + 0.5; return 0.18 + (h % 1000) / 1000 * 0.62 * env; });
    }
    if (w.length !== BARS) {
      const out = [];
      for (let i = 0; i < BARS; i++) { const a = Math.floor(i * w.length / BARS); const b = Math.max(a + 1, Math.floor((i + 1) * w.length / BARS)); out.push(Math.max(...w.slice(a, b))); }
      w = out;
    }
    const mx = Math.max(0.05, ...w);
    return w.map((v) => Math.max(0.12, v / mx));
  }
  const srcOf = (c) => safeUrl(c.audioUrl) || (typeof c.audioData === 'string' && c.audioData.startsWith('data:audio') ? c.audioData : '');

  function voiceHtml(c, size = '') {
    const bars = waveOf(c).map((v) => `<i style="--h:${v.toFixed(2)}"></i>`).join('');
    const playing = P.id === String(c.id);
    return `<div class="bo-voice ${size} ${playing && !P.audio.paused ? 'is-playing' : ''}" data-bo-voice="${esc(c.id)}">
      <button type="button" class="bo-voice__btn" data-bo="play" aria-label="Слушать">${playing && !P.audio.paused ? SVG.pause : SVG.play}</button>
      <div class="bo-voice__body">
        <div class="bo-voice__wave" data-bo="seek" role="slider" aria-label="Перемотка" tabindex="0" aria-valuemin="0" aria-valuemax="100" aria-valuenow="0">${bars}</div>
        <div class="bo-voice__meta"><span class="bo-voice__time">${fmtDur(c.duration) === '0:00' ? '' : fmtDur(c.duration)}</span><button type="button" class="bo-voice__rate" data-bo="rate">${P.rate}×</button></div>
      </div>
    </div>`;
  }

  const P = { audio: new Audio(), id: null, rate: Number(localStorage.getItem('blocko_voice_rate')) || 1, dur: 0, raf: 0, draft: null };
  P.audio.preload = 'metadata';
  function voiceEls(id) { return document.querySelectorAll(`[data-bo-voice="${CSS.escape(String(id))}"]`); }
  function paintVoice() {
    if (!P.id) return;
    const a = P.audio;
    const dur = Number.isFinite(a.duration) && a.duration > 0 ? a.duration : P.dur;
    const p = dur ? Math.min(1, a.currentTime / dur) : 0;
    voiceEls(P.id).forEach((el) => {
      el.classList.toggle('is-playing', !a.paused);
      el.classList.add('is-active');
      const btn = el.querySelector('.bo-voice__btn');
      const want = a.paused ? 'play' : 'pause';
      if (btn.dataset.state !== want) { btn.innerHTML = SVG[want]; btn.dataset.state = want; btn.setAttribute('aria-label', a.paused ? 'Слушать' : 'Пауза'); }
      const bars = el.querySelectorAll('.bo-voice__wave i');
      const n = Math.round(p * bars.length);
      bars.forEach((b, i) => b.classList.toggle('on', i < n));
      el.querySelector('.bo-voice__wave').setAttribute('aria-valuenow', String(Math.round(p * 100)));
      const t = el.querySelector('.bo-voice__time');
      if (t) t.textContent = a.paused && a.currentTime === 0 ? fmtDur(dur) : fmtDur(a.currentTime);
    });
  }
  function loop() { paintVoice(); if (!P.audio.paused) P.raf = requestAnimationFrame(loop); }
  function resetVoice(id) {
    voiceEls(id).forEach((el) => {
      el.classList.remove('is-playing', 'is-active');
      const btn = el.querySelector('.bo-voice__btn'); btn.innerHTML = SVG.play; btn.dataset.state = 'play';
      el.querySelectorAll('.bo-voice__wave i').forEach((b) => b.classList.remove('on'));
      const c = voiceData(id);
      const t = el.querySelector('.bo-voice__time'); if (t && c) t.textContent = c.duration ? fmtDur(c.duration) : '';
    });
  }
  ['play', 'pause', 'ended'].forEach((ev) => P.audio.addEventListener(ev, () => { cancelAnimationFrame(P.raf); if (ev === 'ended') { const id = P.id; P.audio.currentTime = 0; resetVoice(id); P.id = null; return; } loop(); }));
  P.audio.addEventListener('loadedmetadata', () => {
    // У записей MediaRecorder длительность бывает Infinity — просим браузер её досчитать
    if (P.audio.duration === Infinity) { const t = P.audio.currentTime; P.audio.currentTime = 1e7; P.audio.addEventListener('timeupdate', function fix() { P.audio.removeEventListener('timeupdate', fix); P.audio.currentTime = t; }); }
  });
  P.audio.addEventListener('error', () => { if (P.id) { toast('Не воспроизводится', 'Файл повреждён или формат не поддерживается этим браузером.', 'alert-triangle', 'text-red-500', 'bg-red-50'); resetVoice(P.id); P.id = null; } });

  const EXT = new Map(); // голосовые вне доски (чат): id → { duration, wave, audioUrl | audioData }
  function voiceData(id) { return id === 'draft' ? P.draft : EXT.get(String(id)) || findCard(id).card; }
  function playVoice(id, at) {
    const c = voiceData(id);
    const src = c && (c.__src || srcOf(c));
    if (!src) return toast('Нет записи', 'У этой заметки нет звука.', 'mic-off', 'text-amber-500', 'bg-amber-50');
    if (P.id !== String(id)) {
      if (P.id) { P.audio.pause(); resetVoice(P.id); }
      P.id = String(id); P.dur = Number(c.duration) || 0;
      P.audio.src = src;
    }
    P.audio.playbackRate = P.rate;
    const go = () => { if (at != null) { const d = Number.isFinite(P.audio.duration) && P.audio.duration > 0 ? P.audio.duration : P.dur; if (d) P.audio.currentTime = at * d; } P.audio.play().catch(() => toast('Не воспроизводится', 'Браузер не смог открыть запись.', 'alert-triangle', 'text-red-500', 'bg-red-50')); };
    if (at != null && P.audio.readyState < 1 && !P.dur) P.audio.addEventListener('loadedmetadata', go, { once: true }); else go();
  }
  function toggleVoice(id) { if (P.id === String(id) && !P.audio.paused) P.audio.pause(); else playVoice(id); }

  // ------------------------------------------------------------------
  // Опросы
  // ------------------------------------------------------------------
  function pollState(c) {
    const opts = (Array.isArray(c.options) ? c.options : []).map((o) => ({ text: o.text, votes: Array.isArray(o.votes) ? o.votes : [] }));
    const voters = new Set(); opts.forEach((o) => o.votes.forEach((v) => voters.add(v)));
    const total = opts.reduce((s, o) => s + o.votes.length, 0);
    const mine = opts.map((o) => o.votes.includes(me()));
    const voted = mine.some(Boolean);
    const max = Math.max(0, ...opts.map((o) => o.votes.length));
    return { opts, total, voters: voters.size, mine, voted, show: voted || c.closed, max };
  }
  function avatarStack(ids, n = 3) {
    if (typeof getAvatarHTML !== 'function' || !ids.length) return '';
    const u = users();
    return `<span class="bo-stack">${ids.slice(0, n).map((id) => getAvatarHTML(u[id] || { name: '?' }, 'w-5 h-5')).join('')}</span>`;
  }
  function pollOptions(c, big) {
    const s = pollState(c);
    const multi = !!c.multi;
    return s.opts.map((o, i) => {
      const pct = s.total ? Math.round(o.votes.length / s.total * 100) : 0;
      const lead = s.show && o.votes.length && o.votes.length === s.max;
      return `<button type="button" data-bo="vote" data-i="${i}" class="bo-opt ${s.mine[i] ? 'is-mine' : ''} ${s.show ? 'is-shown' : ''} ${lead ? 'is-lead' : ''} ${big ? 'is-big' : ''}" ${c.closed ? 'disabled' : ''} aria-pressed="${s.mine[i]}">
        <span class="bo-opt__fill" style="width:${s.show ? pct : 0}%"></span>
        <span class="bo-opt__mark ${multi ? 'is-sq' : ''}">${s.mine[i] ? SVG.check : ''}</span>
        <span class="bo-opt__text">${esc(o.text)}</span>
        ${s.show ? `${big && !c.isAnonymous ? avatarStack(o.votes) : ''}<span class="bo-opt__pct">${pct}%</span>` : ''}
      </button>`;
    }).join('');
  }
  function pollMeta(c) {
    const s = pollState(c);
    const bits = [`${s.voters} ${plural(s.voters, 'голос', 'голоса', 'голосов')}`];
    if (c.isAnonymous) bits.push('анонимно');
    if (c.multi) bits.push('несколько ответов');
    return `<span class="bo-muted">${bits.join(' · ')}</span>`;
  }
  function vote(cardId, i) {
    const { col, card } = findCard(cardId);
    if (!card || card.closed || !me()) return;
    const uid = me();
    const options = (card.options || []).map((o, idx) => {
      let v = (o.votes || []).filter((x) => x !== uid);
      const had = (o.votes || []).includes(uid);
      if (idx === i) { if (!had) v = v.concat(uid); } else if (card.multi && had) v = v.concat(uid);
      return { ...o, votes: v };
    });
    if (navigator.vibrate) navigator.vibrate(8);
    update(card, col, { options });
    if (isLocalBoardSafe()) return;
    refresh(cardId);
  }
  const isLocalBoardSafe = () => typeof isLocalBoard !== 'undefined' && isLocalBoard;
  // Облачная доска перерисуется по снимку из базы; до этого обновляем карточку и окно сразу
  function refresh(cardId) {
    const { col, card } = findCard(cardId);
    if (!card) return;
    document.querySelectorAll(`#board .card-item[data-card="${CSS.escape(String(cardId))}"]`).forEach((el) => {
      const wrap = document.createElement('div');
      wrap.innerHTML = BO.card(card, { colId: col.id, isViewer: !canEdit(), title: esc(card.title || ''), comments: '', avatar: '' }) || '';
      const fresh = wrap.firstElementChild;
      if (fresh) { el.replaceWith(fresh); if (window.lucide) lucide.createIcons({ root: fresh }); }
    });
    if (isViewing(cardId)) rerenderView();
  }

  // ------------------------------------------------------------------
  // Таблицы
  // ------------------------------------------------------------------
  function tableModel(c) {
    const rows = Math.max(0, Number(c.rows) || 0), cols = Math.max(0, Number(c.cols) || 0);
    const data = c.tableData || {};
    const cell = (r, k) => { const row = data[r] || data[String(r)]; return row && row[k] != null ? String(row[k]) : ''; };
    const heads = Array.from({ length: cols }, (_, k) => (c.colHeaders && c.colHeaders[k] != null ? String(c.colHeaders[k]) : `Колонка ${k + 1}`));
    const rowHeads = Array.from({ length: rows }, (_, r) => (c.rowHeaders && c.rowHeaders[r] != null ? String(c.rowHeaders[r]) : String(r + 1)));
    return { rows, cols, cell, heads, rowHeads };
  }
  const num = (v) => { const s = String(v).replace(/[\s $€₴₽%]/g, '').replace(',', '.'); return s && /^-?\d+(\.\d+)?$/.test(s) ? Number(s) : null; };
  function filledRows(m) { let last = -1; for (let r = 0; r < m.rows; r++) for (let k = 0; k < m.cols; k++) if (m.cell(r, k).trim()) last = r; return last + 1; }
  function tablePreview(c) {
    const m = tableModel(c);
    const rn = Math.min(4, Math.max(1, filledRows(m))), cn = Math.min(3, m.cols);
    if (!m.cols) return '<div class="bo-empty">Пустая таблица</div>';
    const head = `<tr>${m.heads.slice(0, cn).map((h) => `<th>${esc(h)}</th>`).join('')}${m.cols > cn ? '<th class="bo-more">…</th>' : ''}</tr>`;
    const body = Array.from({ length: rn }, (_, r) => `<tr>${Array.from({ length: cn }, (_, k) => { const v = m.cell(r, k); return `<td class="${num(v) != null ? 'is-num' : ''}">${esc(v) || '<span class="bo-dash">—</span>'}</td>`; }).join('')}${m.cols > cn ? '<td class="bo-more"></td>' : ''}</tr>`).join('');
    return `<div class="bo-mini"><table>${head}${body}</table></div>`;
  }
  function tableFull(c) {
    const m = tableModel(c);
    const sums = m.heads.map((_, k) => { let s = 0, n = 0, all = true; for (let r = 0; r < m.rows; r++) { const v = m.cell(r, k); if (!v.trim()) continue; const x = num(v); if (x == null) { all = false; break; } s += x; n++; } return all && n > 1 ? s : null; });
    const hasSum = sums.some((v) => v != null);
    const fmt = (v) => Number.isInteger(v) ? v.toLocaleString('ru-RU') : v.toLocaleString('ru-RU', { maximumFractionDigits: 2 });
    return `<div class="bo-tablebox">${canEdit() ? `<button type="button" class="bo-tedit" data-bo="edit-table" aria-label="Редактировать таблицу">${icon('pencil', 'w-4 h-4')}<span>Редактировать</span></button>` : ''}<div class="bo-tablewrap"><table class="bo-table">
      <thead><tr><th class="bo-rh">#</th>${m.heads.map((h) => `<th>${esc(h)}</th>`).join('')}</tr></thead>
      <tbody>${Array.from({ length: m.rows }, (_, r) => `<tr><th class="bo-rh">${esc(m.rowHeads[r])}</th>${Array.from({ length: m.cols }, (_, k) => { const v = m.cell(r, k); return `<td class="${num(v) != null ? 'is-num' : ''}">${esc(v)}</td>`; }).join('')}</tr>`).join('')}</tbody>
      ${hasSum ? `<tfoot><tr><th class="bo-rh">Σ</th>${sums.map((s) => `<td class="is-num">${s == null ? '' : fmt(s)}</td>`).join('')}</tr></tfoot>` : ''}
    </table></div></div>`;
  }
  function tableToText(c, sep) {
    const m = tableModel(c);
    const q = (v) => (sep === ',' && /[",\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v.replace(/[\t\n]/g, ' '));
    const lines = [m.heads.map(q).join(sep)];
    for (let r = 0; r < m.rows; r++) lines.push(Array.from({ length: m.cols }, (_, k) => q(m.cell(r, k))).join(sep));
    return lines.join('\n');
  }
  /** Разбор вставки из Excel / Google Таблиц / CSV */
  function parseGrid(text) {
    text = String(text || '').replace(/\r/g, '').replace(/\n+$/, '');
    if (!text.trim()) return [];
    const sep = text.includes('\t') ? '\t' : (text.split('\n')[0].split(';').length > text.split('\n')[0].split(',').length ? ';' : ',');
    const rows = []; let row = [], cur = '', q = false;
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (q) { if (ch === '"' && text[i + 1] === '"') { cur += '"'; i++; } else if (ch === '"') q = false; else cur += ch; continue; }
      if (ch === '"' && !cur) { q = true; continue; }
      if (ch === sep) { row.push(cur); cur = ''; continue; }
      if (ch === '\n') { row.push(cur); rows.push(row); row = []; cur = ''; continue; }
      cur += ch;
    }
    row.push(cur); rows.push(row);
    const w = Math.min(26, Math.max(...rows.map((r) => r.length)));
    return rows.slice(0, 200).map((r) => Array.from({ length: w }, (_, k) => String(r[k] || '').trim().slice(0, 500)));
  }
  function download(name, text, type) {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob(['﻿' + text], { type }));
    a.download = name;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  const fileName = (t, ext) => `${String(t || 'blocko').replace(/[\\/:*?"<>|]+/g, ' ').trim().slice(0, 80) || 'blocko'}.${ext}`;

  // ------------------------------------------------------------------
  // Таймеры
  // ------------------------------------------------------------------
  const startOf = (c) => { const t = Date.parse(c.createdAt) || Number(String(c.id).replace(/\D+/g, '').slice(0, 13)) || 0; return t > 9e11 ? t : 0; };
  function timerParts(target) {
    let ms = target - Date.now();
    const done = ms <= 0; ms = Math.abs(ms);
    const d = Math.floor(ms / 864e5), h = Math.floor(ms % 864e5 / 36e5), m = Math.floor(ms % 36e5 / 6e4), s = Math.floor(ms % 6e4 / 1e3);
    return { done, d, h, m, s, left: target - Date.now() };
  }
  const whenText = (t) => new Date(t).toLocaleString('ru-RU', { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' });
  function timerInner(c, big, start) {
    const target = Date.parse(c.targetDate);
    if (!target) return '<div class="bo-empty">Дата не указана</div>';
    const p = timerParts(target);
    const st = start != null ? start : startOf(c);
    const prog = st && target > st ? Math.min(100, Math.max(0, (Date.now() - st) / (target - st) * 100)) : null;
    const tone = p.done ? 'is-done' : p.left < 864e5 ? 'is-hot' : p.left < 3 * 864e5 ? 'is-warm' : '';
    const seg = (v, l) => `<span class="bo-seg"><b>${v}</b><small>${l}</small></span>`;
    const segs = p.done ? `<div class="bo-timer__done">${SVG.check}<span>Время вышло</span></div>`
      : `<div class="bo-timer__segs">${p.d ? seg(p.d, plural(p.d, 'день', 'дня', 'дней')) : ''}${seg(pad(p.h), 'ч')}${seg(pad(p.m), 'мин')}${big || !p.d ? seg(pad(p.s), 'сек') : ''}</div>`;
    return `<div class="bo-timer ${tone} ${big ? 'is-big' : ''}" data-bo-timer="${esc(c.targetDate)}" data-bo-start="${st}" data-bo-big="${big ? 1 : ''}">
      ${segs}
      ${prog != null && !p.done ? `<div class="bo-timer__bar"><i style="width:${prog.toFixed(1)}%"></i></div>` : ''}
      <div class="bo-timer__when">${p.done ? 'Было' : 'До'} ${esc(whenText(target))}</div>
    </div>`;
  }
  function tickTimers() {
    document.querySelectorAll('[data-bo-timer]').forEach((el) => {
      const wrap = document.createElement('div');
      wrap.innerHTML = timerInner({ targetDate: el.dataset.boTimer }, !!el.dataset.boBig, Number(el.dataset.boStart) || 0);
      el.replaceWith(wrap.firstElementChild);
    });
  }
  setInterval(() => { if (!document.hidden) tickTimers(); }, 1000);
  function icsFor(c) {
    const t = new Date(Date.parse(c.targetDate));
    const z = (d) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
    const e = new Date(t.getTime() + 30 * 6e4);
    const safe = (s) => String(s || '').replace(/[\\;,]/g, (m) => `\\${m}`).replace(/\n/g, '\\n');
    return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Blocko//RU', 'BEGIN:VEVENT', `UID:${c.id}@blocko.cloud`, `DTSTAMP:${z(new Date())}`, `DTSTART:${z(t)}`, `DTEND:${z(e)}`, `SUMMARY:${safe(c.title)}`, 'BEGIN:VALARM', 'TRIGGER:-PT1H', 'ACTION:DISPLAY', `DESCRIPTION:${safe(c.title)}`, 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  }

  // ------------------------------------------------------------------
  // Быстрый список
  // ------------------------------------------------------------------
  const ring = (pct, done) => `<span class="bo-ring ${done ? 'is-done' : ''}" style="--p:${pct}"><span>${done ? SVG.check : ''}</span></span>`;
  function todoItems(c, limit, big) {
    const list = Array.isArray(c.checklist) ? c.checklist : [];
    const shown = limit ? list.slice(0, limit) : list;
    return shown.map((it, i) => `<div class="bo-todo__row ${it.isCompleted ? 'is-done' : ''}">
      <button type="button" data-bo="todo" data-i="${i}" class="bo-todo__item" aria-pressed="${!!it.isCompleted}"><span class="bo-check">${it.isCompleted ? SVG.check : ''}</span><span class="bo-todo__text">${esc(it.text)}</span></button>
      ${big && canEdit() ? `<button type="button" data-bo="todo-del" data-i="${i}" class="bo-todo__del" aria-label="Удалить пункт">${icon('x', 'w-4 h-4')}</button>` : ''}
    </div>`).join('');
  }
  function toggleTodo(cardId, i) {
    const { col, card } = findCard(cardId);
    if (!card || !Array.isArray(card.checklist) || !card.checklist[i]) return;
    const checklist = card.checklist.map((it, idx) => (idx === i ? { ...it, isCompleted: !it.isCompleted } : it));
    const all = checklist.every((x) => x.isCompleted);
    if (navigator.vibrate) navigator.vibrate(6);
    update(card, col, { checklist });
    if (all && checklist[i].isCompleted && typeof fireConfetti === 'function') fireConfetti();
    if (!isLocalBoardSafe()) refresh(cardId); else if (isViewing(cardId)) rerenderView();
  }
  function todoEdit(cardId, fn) {
    const { col, card } = findCard(cardId);
    if (!card) return;
    const checklist = fn((card.checklist || []).slice());
    update(card, col, { checklist });
    if (!isLocalBoardSafe()) refresh(cardId); else if (isViewing(cardId)) rerenderView();
  }

  // ------------------------------------------------------------------
  // Закладки
  // ------------------------------------------------------------------
  function host(url) { try { return new URL(url).hostname.replace(/^www\./, ''); } catch (e) { return String(url || '').replace(/^https?:\/\//, '').split('/')[0]; } }
  const favicon = (url) => { const h = host(url); return h ? `https://www.google.com/s2/favicons?domain=${encodeURIComponent(h)}&sz=64` : ''; };
  function linkRow(c, big) {
    const url = safeUrl(c.url) || '';
    const h = host(url);
    return `<a href="${esc(url || '#')}" target="_blank" rel="noopener noreferrer" class="bo-link ${big ? 'is-big' : ''}" data-bo="link">
      <span class="bo-link__ico"><img src="${esc(favicon(url))}" alt="" loading="lazy" onerror="this.replaceWith(Object.assign(document.createElement('b'),{textContent:${jsArg((h[0] || '?').toUpperCase())}}))"></span>
      <span class="bo-link__txt"><b>${esc(h || url)}</b><small>${esc(url.replace(/^https?:\/\/(www\.)?/, '').replace(/\/$/, '') || '')}</small></span>
      ${icon('arrow-up-right', 'w-4 h-4 bo-link__go')}
    </a>`;
  }

  // ------------------------------------------------------------------
  // Карточки в колонке
  // ------------------------------------------------------------------
  const BO = {};
  BO.card = function (c, ctx) {
    switch (c.type) {
      case 'audio': {
        const def = !c.title || c.title === 'Голосовая заметка';
        return shell(c, ctx, voiceHtml(c), { delLabel: 'голосовое', noTitle: def });
      }
      case 'poll': {
        const s = pollState(c);
        return shell(c, ctx, `<div class="bo-poll">${pollOptions(c)}</div>`, {
          delLabel: 'опрос',
          badge: c.closed ? '<span class="bo-badge">завершён</span>' : (!s.voted ? '<span class="bo-badge is-k">ваш голос</span>' : ''),
          foot: `${!c.isAnonymous && s.voters ? avatarStack([...new Set(s.opts.flatMap((o) => o.votes))]) : ''}${pollMeta(c)}`,
        });
      }
      case 'table': {
        const m = tableModel(c);
        return shell(c, ctx, tablePreview(c), {
          delLabel: 'таблицу',
          foot: `<span class="bo-muted">${m.rows} × ${m.cols}</span>${ctx.isViewer ? '' : `<button type="button" data-action="openTable" data-col="${esc(ctx.colId)}" data-card="${esc(c.id)}" class="bo-chipbtn">${icon('pencil', 'w-3 h-3')}Редактировать</button>`}`,
        });
      }
      case 'timer':
        return shell(c, ctx, timerInner(c), { delLabel: 'таймер' });
      case 'todo': {
        const list = Array.isArray(c.checklist) ? c.checklist : [];
        const done = list.filter((x) => x.isCompleted).length;
        const pct = list.length ? Math.round(done / list.length * 100) : 0;
        const LIM = 5;
        const more = list.length - LIM;
        return shell(c, ctx, `<div class="bo-todo">${todoItems(c, LIM)}</div>${more > 0 ? `<div class="bo-more-row">Ещё ${more} ${plural(more, 'пункт', 'пункта', 'пунктов')}</div>` : ''}`, {
          delLabel: 'список',
          badge: `<span class="bo-kind__right">${ring(pct, list.length && done === list.length)}<span>${done}/${list.length}</span></span>`,
        });
      }
      case 'link':
        return shell(c, ctx, linkRow(c), { delLabel: 'закладку' });
      default: return null;
    }
  };

  // ------------------------------------------------------------------
  // Окно просмотра
  // ------------------------------------------------------------------
  let viewing = null; // { colId, cardId }
  const isViewing = (id) => viewing && String(viewing.cardId) === String(id) && !document.getElementById('contentViewModal').classList.contains('hidden');
  function head(type, extra = '') { const k = KINDS[type]; return `<div class="bo-vhead" style="--k:${k[2]}">${icon(k[0], 'w-4 h-4')}<span>${k[1]}</span>${extra}</div>`; }
  BO.view = function (card, colId) {
    if (!KINDS[card.type]) return null;
    viewing = { colId, cardId: card.id };
    const ed = canEdit();
    switch (card.type) {
      case 'audio': return {
        header: head('audio', card.duration ? `<span class="bo-vhead__x">${fmtDur(card.duration)}</span>` : ''),
        body: `<div class="bo-vbox">${voiceHtml(card, 'is-big')}</div>
          <div class="bo-vactions">${srcOf(card) ? `<a class="bo-btn" href="${esc(srcOf(card))}" download="${esc(fileName(card.title || 'Голосовое', /mp4|m4a/.test(card.mime || '') ? 'm4a' : 'webm'))}" target="_blank" rel="noopener">${icon('download', 'w-4 h-4')}Скачать</a>` : ''}</div>`,
      };
      case 'poll': {
        const s = pollState(card);
        const author = card.author && card.author.id === me();
        return {
          header: head('poll', card.closed ? '<span class="bo-vhead__x">завершён</span>' : ''),
          body: `<div class="bo-poll is-big">${pollOptions(card, true)}</div>
            <div class="bo-vmeta">${pollMeta(card)}${!s.voted && !card.closed ? '<span class="bo-muted">· выберите вариант — результаты откроются после голоса</span>' : ''}</div>
            ${!card.isAnonymous && s.voters ? `<div class="bo-voters">${s.opts.map((o) => o.votes.length ? `<div><b>${esc(o.text)}</b><span>${o.votes.map((id) => esc((users()[id] || {}).name || 'Участник')).join(', ')}</span></div>` : '').join('')}</div>` : ''}
            ${ed || author ? `<div class="bo-vactions">${s.voted && !card.closed ? `<button type="button" class="bo-btn" data-bo="retract">${icon('undo-2', 'w-4 h-4')}Отозвать голос</button>` : ''}<button type="button" class="bo-btn" data-bo="close-poll">${icon(card.closed ? 'play' : 'lock', 'w-4 h-4')}${card.closed ? 'Возобновить опрос' : 'Завершить опрос'}</button></div>` : ''}`,
        };
      }
      case 'table': {
        const m = tableModel(card);
        return {
          header: head('table', `<span class="bo-vhead__x">${m.rows} × ${m.cols}</span>`),
          body: `${tableFull(card)}
            <div class="bo-vactions"><button type="button" class="bo-btn" data-bo="tsv">${icon('copy', 'w-4 h-4')}Копировать для Excel</button><button type="button" class="bo-btn" data-bo="csv">${icon('download', 'w-4 h-4')}Скачать CSV</button></div>`,
        };
      }
      case 'timer': return {
        header: head('timer'),
        body: `<div class="bo-vbox">${timerInner(card, true)}</div>
          <div class="bo-vactions"><button type="button" class="bo-btn" data-bo="ics">${icon('calendar-plus', 'w-4 h-4')}Добавить в календарь</button></div>`,
      };
      case 'todo': {
        const list = card.checklist || [];
        const done = list.filter((x) => x.isCompleted).length;
        const pct = list.length ? Math.round(done / list.length * 100) : 0;
        return {
          header: head('todo', `<span class="bo-vhead__x">${done} из ${list.length}</span>`),
          body: `<div class="bo-progress"><i style="width:${pct}%"></i></div>
            <div class="bo-todo is-big">${todoItems(card, 0, true)}</div>
            ${ed ? `<form class="bo-todo__add" data-bo-form="todo-add"><span class="bo-check is-plus">${icon('plus', 'w-3.5 h-3.5')}</span><input name="t" maxlength="300" placeholder="Новый пункт — Enter" autocomplete="off"></form>` : ''}
            ${ed && done ? `<div class="bo-vactions"><button type="button" class="bo-btn" data-bo="todo-clear">${icon('eraser', 'w-4 h-4')}Убрать выполненные</button><button type="button" class="bo-btn" data-bo="todo-reset">${icon('rotate-ccw', 'w-4 h-4')}Начать заново</button></div>` : ''}`,
        };
      }
      case 'link': return {
        header: head('link'),
        body: `${linkRow(card, true)}
          <div class="bo-vactions"><button type="button" class="bo-btn" data-bo="copy-link">${icon('copy', 'w-4 h-4')}Скопировать ссылку</button></div>`,
      };
    }
    return null;
  };
  function rerenderView() {
    if (!viewing) return;
    const { card } = findCard(viewing.cardId);
    const body = document.getElementById('cvBody');
    if (!card || !body) return;
    const v = BO.view(card, viewing.colId);
    if (!v) return;
    document.getElementById('cvHeader').innerHTML = v.header;
    body.innerHTML = v.body;
    if (window.lucide) lucide.createIcons({ root: body.parentElement });
    paintVoice();
  }
  BO.rerenderView = rerenderView;

  // ------------------------------------------------------------------
  // События: перехватываем раньше общего обработчика доски
  // ------------------------------------------------------------------
  const cardIdOf = (el) => {
    const c = el.closest('.card-item[data-card]');
    if (c) return c.dataset.card;
    if (el.closest('#cvBody') && viewing) return viewing.cardId;
    const v = el.closest('[data-bo-voice]');
    return v ? v.dataset.boVoice : null;
  };
  window.addEventListener('click', (e) => {
    const t = e.target.closest && e.target.closest('[data-bo]');
    if (!t) return;
    const act = t.dataset.bo;
    if (act === 'link') { e.stopPropagation(); return; } // ссылка откроется сама, без окна карточки
    const voiceEl = t.closest('[data-bo-voice]');
    const id = voiceEl ? voiceEl.dataset.boVoice : cardIdOf(t);
    if (!id) return;
    e.preventDefault();
    e.stopPropagation();
    const { col, card } = id === 'draft' ? { col: null, card: P.draft } : findCard(id);
    switch (act) {
      case 'play': toggleVoice(id); break;
      case 'seek': { const r = t.getBoundingClientRect(); playVoice(id, Math.min(0.999, Math.max(0, (e.clientX - r.left) / r.width))); break; }
      case 'rate': {
        P.rate = P.rate === 1 ? 1.5 : P.rate === 1.5 ? 2 : 1;
        try { localStorage.setItem('blocko_voice_rate', String(P.rate)); } catch (er) {}
        P.audio.playbackRate = P.rate;
        document.querySelectorAll('.bo-voice__rate').forEach((b) => { b.textContent = `${P.rate}×`; });
        break;
      }
      case 'vote': vote(id, Number(t.dataset.i)); break;
      case 'retract': {
        const uid = me();
        update(card, col, { options: card.options.map((o) => ({ ...o, votes: (o.votes || []).filter((v) => v !== uid) })) });
        isLocalBoardSafe() ? rerenderView() : refresh(id);
        break;
      }
      case 'close-poll': update(card, col, { closed: !card.closed }); isLocalBoardSafe() ? rerenderView() : refresh(id); break;
      case 'todo': if (canEdit()) toggleTodo(id, Number(t.dataset.i)); break;
      case 'todo-del': todoEdit(id, (l) => { l.splice(Number(t.dataset.i), 1); return l; }); break;
      case 'todo-clear': todoEdit(id, (l) => l.filter((x) => !x.isCompleted)); break;
      case 'todo-reset': todoEdit(id, (l) => l.map((x) => ({ ...x, isCompleted: false }))); break;
      case 'csv': download(fileName(card.title, 'csv'), tableToText(card, ','), 'text/csv;charset=utf-8'); break;
      case 'tsv': navigator.clipboard.writeText(tableToText(card, '\t')).then(() => toast('Скопировано', 'Вставьте в Excel или Google Таблицы — колонки встанут на место.', 'check', 'text-emerald-500', 'bg-emerald-50')); break;
      case 'edit-table': if (typeof openEditModalFromView === 'function') openEditModalFromView(); break;
      case 'ics': download(fileName(card.title, 'ics'), icsFor(card), 'text/calendar;charset=utf-8'); break;
      case 'copy-link': navigator.clipboard.writeText(card.url || '').then(() => toast('Скопировано', 'Ссылка в буфере обмена.', 'check', 'text-emerald-500', 'bg-emerald-50')); break;
    }
  }, true);
  document.addEventListener('submit', (e) => {
    const f = e.target.closest('[data-bo-form="todo-add"]');
    if (!f || !viewing) return;
    e.preventDefault();
    const v = f.t.value.trim();
    if (!v) return;
    const lines = v.split('\n').map((x) => x.trim()).filter(Boolean);
    todoEdit(viewing.cardId, (l) => l.concat(lines.map((text) => ({ text, isCompleted: false }))));
    setTimeout(() => { const inp = document.querySelector('[data-bo-form="todo-add"] input'); if (inp) inp.focus(); }, 30);
  });
  document.addEventListener('keydown', (e) => {
    const w = e.target.closest && e.target.closest('.bo-voice__wave');
    if (!w || !P.id) return;
    if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); P.audio.currentTime = Math.max(0, P.audio.currentTime + (e.key === 'ArrowRight' ? 5 : -5)); paintVoice(); }
  });
  // Закрыли окно просмотра — голосовое из него продолжает играть в карточке; таймер окна перестаёт тикать сам
  BO.hydrate = function () { paintVoice(); };
  /** Плеер голосового для любого места (чат): obj = { id, duration, wave, audioUrl | audioData } */
  BO.voice = function (obj, size = '') { EXT.set(String(obj.id), obj); return voiceHtml(obj, size); };
  BO.fmtDur = fmtDur;
  BO.BARS = BARS;

  // ------------------------------------------------------------------
  // Запись голосового
  // ------------------------------------------------------------------
  const R = { rec: null, stream: null, ctx: null, an: null, chunks: [], peaks: [], t0: 0, timer: 0, raf: 0, blob: null, mime: '', state: 'idle', cancel: false };
  const MAX_SEC = 300;
  const $ = (id) => document.getElementById(id);
  function pickMime() {
    if (!window.MediaRecorder) return '';
    return ['audio/webm;codecs=opus', 'audio/mp4;codecs=mp4a.40.2', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((m) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(m)) || '';
  }
  function setRecState(s) {
    R.state = s;
    $('vmStage').dataset.state = s;
    $('saveAudioBtn').disabled = s !== 'review';
  }
  function drawLive() {
    const cv = $('vmLive');
    if (!cv || !R.an) return;
    const g = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, H = cv.clientHeight;
    if (cv.width !== W * dpr) { cv.width = W * dpr; cv.height = H * dpr; }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    const bw = 3, gap = 2.5, n = Math.floor(W / (bw + gap));
    const src = R.peaks.slice(-n);
    const col = getComputedStyle(cv).color;
    g.fillStyle = col;
    src.forEach((v, i) => {
      const h = Math.max(3, Math.min(1, v * 2.4) * (H - 4));
      const x = W - (src.length - i) * (bw + gap);
      const y = (H - h) / 2;
      g.beginPath(); if (g.roundRect) g.roundRect(x, y, bw, h, 1.5); else g.rect(x, y, bw, h); g.fill();
    });
  }
  function sample() {
    if (!R.an) return;
    const buf = new Uint8Array(R.an.fftSize);
    R.an.getByteTimeDomainData(buf);
    let sum = 0; for (const v of buf) { const x = (v - 128) / 128; sum += x * x; }
    R.peaks.push(Math.sqrt(sum / buf.length));
    drawLive();
    const sec = (Date.now() - R.t0) / 1000;
    $('vmTime').textContent = fmtDur(sec);
    if (sec >= MAX_SEC) stopRecording();
  }
  async function startRecording() {
    if (!navigator.mediaDevices || !window.MediaRecorder) return toast('Не поддерживается', 'Этот браузер не умеет записывать звук. Обновите его или откройте Blocko в Chrome или Safari.', 'mic-off', 'text-red-500', 'bg-red-50');
    try {
      R.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (err) {
      return toast('Нет доступа к микрофону', 'Разрешите микрофон для blocko.cloud в настройках браузера и попробуйте снова.', 'mic-off', 'text-red-500', 'bg-red-50');
    }
    R.mime = pickMime();
    R.chunks = []; R.peaks = []; R.cancel = false; R.blob = null;
    try { R.rec = new MediaRecorder(R.stream, R.mime ? { mimeType: R.mime, audioBitsPerSecond: 48000 } : undefined); } catch (e) { R.rec = new MediaRecorder(R.stream); }
    R.mime = R.rec.mimeType || R.mime || 'audio/webm';
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      R.ctx = new AC();
      R.an = R.ctx.createAnalyser(); R.an.fftSize = 1024;
      R.ctx.createMediaStreamSource(R.stream).connect(R.an);
    } catch (e) { R.an = null; }
    R.rec.ondataavailable = (e) => { if (e.data && e.data.size) R.chunks.push(e.data); };
    R.rec.onstop = onStopped;
    R.rec.start(250);
    R.t0 = Date.now();
    R.timer = setInterval(sample, 90);
    $('vmTime').textContent = '0:00';
    setRecState('recording');
    if (navigator.vibrate) navigator.vibrate(12);
  }
  function stopTracks() {
    clearInterval(R.timer);
    if (R.stream) R.stream.getTracks().forEach((t) => t.stop());
    if (R.ctx) R.ctx.close().catch(() => {});
    R.stream = null; R.ctx = null; R.an = null;
  }
  function stopRecording() { if (R.rec && R.rec.state !== 'inactive') R.rec.stop(); stopTracks(); }
  function cancelRecording() { R.cancel = true; stopRecording(); resetRecorder(); }
  function onStopped() {
    if (R.cancel) return;
    const dur = (Date.now() - R.t0) / 1000;
    if (dur < 0.7 || !R.chunks.length) { toast('Слишком коротко', 'Нажмите на микрофон и говорите — запись остановится по кнопке «Стоп».', 'mic', 'text-amber-500', 'bg-amber-50'); resetRecorder(); return; }
    R.blob = new Blob(R.chunks, { type: R.mime.split(';')[0] });
    const peaks = R.peaks.length ? R.peaks : [0.3];
    const wave = Array.from({ length: BARS }, (_, i) => { const a = Math.floor(i * peaks.length / BARS); const b = Math.max(a + 1, Math.floor((i + 1) * peaks.length / BARS)); return Math.max(...peaks.slice(a, b)); });
    const mx = Math.max(0.01, ...wave);
    if (P.draft && P.draft.__src) URL.revokeObjectURL(P.draft.__src);
    P.draft = { id: 'draft', duration: Math.round(dur * 10) / 10, wave: wave.map((v) => Math.round(Math.sqrt(v / mx) * 100)), __src: URL.createObjectURL(R.blob), mime: R.blob.type };
    $('vmReview').innerHTML = voiceHtml(P.draft, 'is-big');
    $('vmSize').textContent = `${fmtDur(dur)} · ${R.blob.size >= 1048576 ? `${(R.blob.size / 1048576).toFixed(1).replace('.', ',')} МБ` : `${Math.max(1, Math.round(R.blob.size / 1024))} КБ`}`;
    setRecState('review');
  }
  function resetRecorder() {
    if (P.id === 'draft') { P.audio.pause(); P.id = null; }
    R.blob = null;
    setRecState('idle');
  }
  function openRecorder() {
    if (typeof closeMoreAddModal === 'function') closeMoreAddModal();
    const modal = $('voiceMemoModal'), content = $('voiceMemoContent');
    $('voiceMemoTitle').value = '';
    resetRecorder();
    modal.classList.remove('hidden');
    setTimeout(() => { modal.classList.remove('opacity-0'); content.classList.remove('scale-95'); }, 10);
    if (window.lucide) lucide.createIcons({ root: modal });
  }
  function closeRecorder() {
    if (R.state === 'recording') cancelRecording();
    if (P.id === 'draft') { P.audio.pause(); P.id = null; }
    const modal = $('voiceMemoModal'), content = $('voiceMemoContent');
    modal.classList.add('opacity-0'); content.classList.add('scale-95');
    setTimeout(() => modal.classList.add('hidden'), 300);
  }
  const blobToDataUrl = (b) => new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = rej; r.readAsDataURL(b); });
  async function saveRecording() {
    if (!R.blob || !P.draft) return;
    const btn = $('saveAudioBtn');
    btn.disabled = true; btn.textContent = 'Сохраняем…';
    try {
      const ext = /mp4|m4a|aac/.test(R.blob.type) ? 'm4a' : /ogg/.test(R.blob.type) ? 'ogg' : 'webm';
      const file = new File([R.blob], `voice-${Date.now()}.${ext}`, { type: R.blob.type || 'audio/webm' });
      let audioUrl = '', audioData = '';
      if (!isLocalBoardSafe() && window.BlockoBilling) {
        const up = await BlockoBilling.uploadFile(file, { kind: 'chat-file', boardId: BOARD_ID });
        if (up && up.url) audioUrl = up.url;
      }
      if (!audioUrl) {
        if (R.blob.size > 700 * 1024) throw new Error('Запись слишком длинная для сохранения без облачного хранилища — сократите её до 2–3 минут.');
        audioData = await blobToDataUrl(R.blob);
      }
      const title = $('voiceMemoTitle').value.trim().slice(0, 200) || 'Голосовая заметка';
      const cardId = 'audio_' + Date.now();
      insertSpecialCard({ id: cardId, title, type: 'audio', ...(audioUrl ? { audioUrl } : { audioData }), duration: P.draft.duration, wave: P.draft.wave, mime: R.blob.type, author: currentUser, archived: false, columnId: activeColForMore, order: allCards.length, createdAt: new Date().toISOString(), comments: [] });
      if (!isLocalBoardSafe() && typeof logActivity === 'function') logActivity(`Записал(а) голосовое «${title}»`, 'mic');
      closeRecorder();
      toast('Готово', 'Голосовое добавлено на доску.', 'mic', 'text-emerald-500', 'bg-emerald-50');
    } catch (e) {
      if (!(e && e.handled)) toast('Не сохранилось', (e && e.message) || 'Попробуйте ещё раз.', 'alert-circle', 'text-red-500', 'bg-red-50');
    } finally {
      btn.textContent = 'Добавить на доску';
      btn.disabled = R.state !== 'review';
    }
  }
  BO.recorder = { open: openRecorder, close: closeRecorder, start: startRecording, stop: stopRecording, cancel: cancelRecording, retake: () => { resetRecorder(); startRecording(); }, save: saveRecording };

  // ------------------------------------------------------------------
  // Конструктор опроса
  // ------------------------------------------------------------------
  function pollRow(v = '', i = 0) {
    return `<div class="bo-pc__row"><span class="bo-pc__n">${i + 1}</span><input class="poll-opt" maxlength="120" value="${esc(v)}" placeholder="Вариант ${i + 1}"><button type="button" class="bo-pc__x" data-pc="del" aria-label="Убрать вариант">${icon('x', 'w-4 h-4')}</button></div>`;
  }
  function renumber() {
    const rows = [...document.querySelectorAll('#pollOptionsList .bo-pc__row')];
    rows.forEach((r, i) => { r.querySelector('.bo-pc__n').textContent = i + 1; r.querySelector('input').placeholder = `Вариант ${i + 1}`; r.querySelector('.bo-pc__x').disabled = rows.length <= 2; });
    const add = $('pollAddBtn'); if (add) add.disabled = rows.length >= 10;
  }
  BO.poll = {
    editId: null,
    open(card) {
      if (typeof closeMoreAddModal === 'function') closeMoreAddModal();
      this.editId = card ? card.id : null;
      $('pollQuestion').value = card ? card.title || '' : '';
      const opts = card ? (card.options || []).map((o) => o.text) : ['', ''];
      $('pollOptionsList').innerHTML = opts.map((v, i) => pollRow(v, i)).join('');
      $('pollAnonymous').checked = !!(card && card.isAnonymous);
      $('pollMulti').checked = !!(card && card.multi);
      $('pollAnonymous').disabled = !!(card && pollState(card).total);
      $('pollModalTitle').textContent = card ? 'Изменить опрос' : 'Новый опрос';
      $('pollSaveBtn').textContent = card ? 'Сохранить' : 'Создать опрос';
      renumber();
      const modal = $('pollConstructorModal'), content = $('pollConstructorContent');
      modal.classList.remove('hidden');
      if (window.lucide) lucide.createIcons({ root: modal });
      setTimeout(() => { modal.classList.remove('opacity-0'); content.classList.remove('scale-95'); $('pollQuestion').focus(); }, 10);
    },
    add(focus = true) {
      const list = $('pollOptionsList');
      if (list.children.length >= 10) return null;
      list.insertAdjacentHTML('beforeend', pollRow('', list.children.length));
      if (window.lucide) lucide.createIcons({ root: list.lastElementChild });
      renumber();
      const inp = list.lastElementChild.querySelector('input');
      if (focus) inp.focus();
      return inp;
    },
    values() { return [...document.querySelectorAll('#pollOptionsList input')].map((i) => i.value.trim()).filter(Boolean); },
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pc="del"]');
    if (!b) return;
    const rows = document.querySelectorAll('#pollOptionsList .bo-pc__row');
    if (rows.length <= 2) return;
    b.closest('.bo-pc__row').remove();
    renumber();
  });
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || e.isComposing || !e.target.closest) return;
    const inp = e.target.closest('#pollOptionsList input, #pollQuestion');
    if (!inp) return;
    e.preventDefault();
    if (inp.id === 'pollQuestion') { const f = document.querySelector('#pollOptionsList input'); if (f) f.focus(); return; }
    const row = inp.closest('.bo-pc__row');
    const next = row.nextElementSibling;
    if (next) next.querySelector('input').focus();
    else if (inp.value.trim()) { if (!BO.poll.add()) $('pollSaveBtn').focus(); }
  });

  // ------------------------------------------------------------------
  // Конструктор таймера: быстрые варианты
  // ------------------------------------------------------------------
  BO.timerPresets = function () {
    const at = (d, h, m = 0) => { const x = new Date(); x.setDate(x.getDate() + d); x.setHours(h, m, 0, 0); return x; };
    const now = new Date();
    const friday = (() => { const x = at(0, 18); const add = (5 - x.getDay() + 7) % 7 || (now.getHours() >= 18 ? 7 : 0); x.setDate(x.getDate() + add); return x; })();
    const eom = (() => { const x = new Date(now.getFullYear(), now.getMonth() + 1, 0, 18, 0); if (x < now) x.setMonth(x.getMonth() + 1, 0); return x; })();
    const list = [
      ['Через час', new Date(Math.ceil((Date.now() + 36e5) / 3e5) * 3e5)],
      [now.getHours() < 18 ? 'Сегодня в 18:00' : 'Завтра в 18:00', now.getHours() < 18 ? at(0, 18) : at(1, 18)],
      ['Завтра в 10:00', at(1, 10)],
      ['В пятницу 18:00', friday],
      ['Через неделю', at(7, 10)],
      ['Конец месяца', eom],
    ];
    const local = (d) => new Date(d.getTime() - d.getTimezoneOffset() * 6e4).toISOString().slice(0, 16);
    return `<div class="bo-presets">${list.map(([l, d]) => `<button type="button" class="bo-preset" data-at="${local(d)}">${l}</button>`).join('')}</div>`;
  };
  document.addEventListener('click', (e) => {
    const b = e.target.closest('.bo-preset[data-at]');
    if (!b) return;
    const inp = $('timerTargetDate');
    if (!inp) return;
    inp.value = b.dataset.at;
    document.querySelectorAll('.bo-preset').forEach((x) => x.classList.toggle('on', x === b));
    inp.dispatchEvent(new Event('input'));
  });

  // Таблица: создать из вставленных данных
  BO.parseGrid = parseGrid;
  BO.host = host;
  BO.favicon = favicon;
  BO.KINDS = KINDS;

  window.BO = BO;
})();
