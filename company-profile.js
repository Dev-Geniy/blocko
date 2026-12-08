/* Профиль компании: отрисовка блоков (конструктор и публичная страница рисуют одинаково).
   model = { theme: 'modern'|'classic', accent, blocks: [{ id, type, w, data }], stats, team, defaults, joinUrl }
   Все тексты экранируются, картинки и ссылки — только https (почта и телефон — mailto:/tel: из проверенных полей).
   Стили свои (префикс cp-), не зависят от Tailwind: страница выглядит одинаково везде. */
(function (global) {
  'use strict';

  const ACCENTS = {
    blue: ['#3b82f6', '#6366f1'], violet: ['#8b5cf6', '#d946ef'], emerald: ['#10b981', '#14b8a6'],
    orange: ['#f97316', '#f59e0b'], rose: ['#f43f5e', '#ec4899'], slate: ['#64748b', '#334155'],
  };
  const KPI = {
    total: ['layers', 'Задач в работе всего'], done: ['check-circle-2', 'Выполнено'], inProgress: ['loader', 'В процессе'],
    rate: ['percent', 'Доля выполненных'], members: ['users', 'Человек в команде'], activeDays: ['flame', 'Активных дней за год'],
    created30: ['plus-circle', 'Новых задач за 30 дней'], done30: ['badge-check', 'Закрыто за 30 дней'],
  };
  const SOCIAL = {
    telegram: ['send', 'Telegram'], instagram: ['instagram', 'Instagram'], linkedin: ['linkedin', 'LinkedIn'], facebook: ['facebook', 'Facebook'],
    youtube: ['youtube', 'YouTube'], tiktok: ['music-2', 'TikTok'], x: ['twitter', 'X'], behance: ['pen-tool', 'Behance'],
    dribbble: ['dribbble', 'Dribbble'], github: ['github', 'GitHub'], whatsapp: ['message-circle', 'WhatsApp'], website: ['globe', 'Сайт'],
  };
  const ROLE = { owner: 'Руководитель', editor: 'Команда' };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  function url(u) {
    if (!u || typeof u !== 'string' || u.length > 2000) return '';
    try { const x = new URL(u.trim()); return x.protocol === 'https:' ? x.href : ''; } catch (e) { return ''; }
  }
  const ico = (name, cls = '') => `<i data-lucide="${esc(name)}" class="cp-i ${cls}"></i>`;
  const plural = (n, a, b, c) => { const m10 = n % 10, m100 = n % 100; return m10 === 1 && m100 !== 11 ? a : m10 >= 2 && m10 <= 4 && (m100 < 10 || m100 >= 20) ? b : c; };
  const fmt = (n) => Number(n || 0).toLocaleString('ru-RU');
  const paras = (t) => esc(t).split(/\n{2,}/).map((p) => `<p>${p.replace(/\n/g, '<br>')}</p>`).join('');
  const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';

  // ---------- стили ----------
  const CSS = `
  .cp{--ac:#3b82f6;--ac2:#6366f1;--bg:#07090f;--card:rgba(255,255,255,.035);--line:rgba(255,255,255,.08);--fg:#f1f5f9;--muted:#94a3b8;--soft:rgba(255,255,255,.06);
    position:relative;background:var(--bg);color:var(--fg);font:15px/1.55 Inter,system-ui,-apple-system,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased;isolation:isolate;overflow:hidden}
  .cp[data-theme=modern]::before{content:"";position:absolute;inset:-20% -10% auto;height:620px;background:radial-gradient(60% 60% at 30% 0%,color-mix(in srgb,var(--ac) 26%,transparent),transparent 70%),radial-gradient(50% 50% at 85% 10%,color-mix(in srgb,var(--ac2) 20%,transparent),transparent 70%);z-index:-1;pointer-events:none}
  .cp[data-theme=classic]{--bg:#f5f6f8;--card:#fff;--line:#e3e6eb;--fg:#0f172a;--muted:#5b6476;--soft:#f1f3f6}
  .cp *{box-sizing:border-box}
  .cp a{color:inherit;text-decoration:none}
  .cp-wrap{max-width:1040px;margin:0 auto;padding:28px 20px 40px}
  .cp-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}
  .cp-full{grid-column:1/-1}
  .cp-grid>*{min-width:0}
  .cp-full .cp-hm{--c:14px}
  @media(max-width:720px){.cp-full .cp-hm{--c:11px}.cp-hbody{padding:0 18px 20px}.cp-logo{width:76px;height:76px;margin-top:-38px;border-radius:20px}.cp-cover{height:160px}.cp-card{padding:18px;border-radius:20px}.cp-cta .cp-btn{width:100%}}
  @media(max-width:720px){.cp-grid{grid-template-columns:1fr}.cp-wrap{padding:16px 12px 28px}}
  .cp-card{position:relative;height:100%;background:var(--card);border:1px solid var(--line);border-radius:24px;padding:24px;overflow:hidden}
  .cp[data-theme=modern] .cp-card{backdrop-filter:blur(14px);box-shadow:inset 0 1px 0 rgba(255,255,255,.04)}
  .cp[data-theme=classic] .cp-card{box-shadow:0 1px 2px rgba(15,23,42,.04),0 8px 24px -12px rgba(15,23,42,.08)}
  .cp-h{display:flex;align-items:center;gap:10px;margin:0 0 16px;font-size:12px;font-weight:800;letter-spacing:.12em;text-transform:uppercase;color:var(--muted)}
  .cp-h::before{content:"";width:8px;height:8px;border-radius:3px;background:linear-gradient(135deg,var(--ac),var(--ac2));flex:none}
  .cp[data-theme=classic] .cp-h{letter-spacing:.08em}
  .cp-i{width:18px;height:18px;flex:none;stroke-width:2}
  .cp-muted{color:var(--muted)}
  .cp-text p{margin:0 0 12px;font-size:16px;line-height:1.7}
  .cp-text p:last-child{margin:0}
  .cp-text h2{margin:0 0 12px;font-size:24px;line-height:1.25;letter-spacing:-.01em}
  .cp[data-theme=classic] .cp-text h2{font-family:Georgia,'Times New Roman',serif;font-weight:600}
  .cp-empty{display:flex;align-items:center;gap:10px;padding:18px;border:1.5px dashed var(--line);border-radius:16px;color:var(--muted);font-size:13px}
  /* шапка */
  .cp-hero{border-radius:28px;overflow:hidden;border:1px solid var(--line);background:var(--card)}
  .cp-cover{position:relative;height:230px;background:linear-gradient(120deg,var(--ac),var(--ac2));overflow:hidden}
  .cp-cover img{width:100%;height:100%;object-fit:cover;display:block}
  .cp-cover::after{content:"";position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.45),transparent 60%)}
  .cp-cover.cp-mesh::before{content:"";position:absolute;inset:0;background:radial-gradient(40% 70% at 20% 20%,rgba(255,255,255,.35),transparent 60%),radial-gradient(40% 60% at 90% 80%,rgba(0,0,0,.25),transparent 60%)}
  .cp-hbody{position:relative;padding:0 28px 26px;display:flex;flex-wrap:wrap;align-items:flex-end;gap:18px}
  .cp-logo{width:96px;height:96px;margin-top:-48px;border-radius:26px;background:var(--card);border:4px solid var(--bg);overflow:hidden;flex:none;display:flex;align-items:center;justify-content:center;font-weight:800;font-size:34px;color:#fff;background-image:linear-gradient(135deg,var(--ac),var(--ac2));box-shadow:0 12px 30px -10px rgba(0,0,0,.45)}
  .cp[data-theme=classic] .cp-logo{border-color:#fff}
  .cp-logo img{width:100%;height:100%;object-fit:cover;background:#fff}
  .cp-hname{min-width:0;flex:1 1 280px;padding-top:14px}
  .cp-hname h1{margin:0;font-size:clamp(26px,4vw,38px);line-height:1.1;letter-spacing:-.02em;font-weight:800}
  .cp[data-theme=classic] .cp-hname h1{font-family:Georgia,'Times New Roman',serif;font-weight:700;letter-spacing:-.01em}
  .cp-hname p{margin:8px 0 0;font-size:16px;color:var(--muted)}
  .cp-chips{display:flex;flex-wrap:wrap;gap:8px;padding-top:12px}
  .cp-chip{display:inline-flex;align-items:center;gap:6px;padding:7px 12px;border-radius:999px;background:var(--soft);border:1px solid var(--line);font-size:12.5px;font-weight:600;color:var(--fg)}
  .cp-chip .cp-i{width:14px;height:14px;color:var(--ac)}
  /* показатели */
  .cp-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
  .cp-kpi{padding:16px;border-radius:18px;background:var(--soft);border:1px solid var(--line)}
  .cp-kpi .cp-i{color:var(--ac)}
  .cp-kpi b{display:block;margin-top:10px;font-size:32px;line-height:1;font-weight:800;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
  .cp-kpi span{display:block;margin-top:6px;font-size:12.5px;color:var(--muted)}
  /* диаграммы */
  .cp-bars{display:flex;align-items:flex-end;gap:8px;height:170px;padding-top:8px}
  .cp-bar{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;height:100%;justify-content:flex-end}
  .cp-bar div{width:100%;display:flex;gap:3px;align-items:flex-end;height:100%}
  .cp-bar i{flex:1;border-radius:6px 6px 2px 2px;min-height:3px}
  .cp-bar i.c{background:color-mix(in srgb,var(--muted) 30%,transparent)}
  .cp-bar i.d{background:linear-gradient(to top,var(--ac),var(--ac2))}
  .cp-bar span{font-size:10.5px;color:var(--muted)}
  .cp-legend{display:flex;flex-wrap:wrap;gap:14px;margin-top:14px;font-size:12.5px;color:var(--muted)}
  .cp-legend span{display:inline-flex;align-items:center;gap:6px}
  .cp-legend em{width:10px;height:10px;border-radius:3px;display:inline-block}
  .cp-donut{display:flex;align-items:center;gap:24px;flex-wrap:wrap}
  .cp-donut svg{width:150px;height:150px;flex:none}
  .cp-donut .big{font-size:26px;font-weight:800;fill:var(--fg)}
  .cp-donut .sm{font-size:10px;fill:var(--muted)}
  .cp-rows{display:grid;gap:10px;flex:1;min-width:160px}
  .cp-row{display:flex;align-items:center;gap:10px;font-size:14px}
  .cp-row b{margin-left:auto;font-variant-numeric:tabular-nums}
  /* активность */
  .cp-hm{display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,var(--c));grid-auto-columns:var(--c);gap:3px;--c:11px;overflow:hidden}
  .cp-hm i{width:var(--c);height:var(--c);border-radius:3px;background:var(--soft);outline:1px solid var(--line);outline-offset:-1px}
  .cp-hm i[data-l="1"]{background:color-mix(in srgb,var(--ac) 28%,transparent)}
  .cp-hm i[data-l="2"]{background:color-mix(in srgb,var(--ac) 50%,transparent)}
  .cp-hm i[data-l="3"]{background:color-mix(in srgb,var(--ac) 75%,transparent)}
  .cp-hm i[data-l="4"]{background:var(--ac)}
  .cp-hm i.o{visibility:hidden}
  .cp-hmwrap{overflow-x:auto;padding-bottom:4px;direction:rtl}
  .cp-hmwrap>*{direction:ltr}
  /* команда */
  .cp-team{display:grid;grid-template-columns:repeat(auto-fill,minmax(150px,1fr));gap:12px}
  .cp-member{display:flex;align-items:center;gap:10px;padding:10px;border-radius:16px;background:var(--soft);border:1px solid var(--line);min-width:0}
  .cp-ava{width:42px;height:42px;border-radius:50%;flex:none;overflow:hidden;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;color:#fff;background:linear-gradient(135deg,var(--ac),var(--ac2))}
  .cp-ava img{width:100%;height:100%;object-fit:cover}
  .cp-member b{display:block;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .cp-member .cp-role{display:block;font-size:12px;color:var(--muted)}
  .cp-stack{display:flex;align-items:center}
  .cp-stack .cp-ava{margin-left:-10px;border:3px solid var(--bg)}
  .cp-stack .cp-ava:first-child{margin-left:0}
  /* портфолио */
  .cp-pf{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px}
  .cp-full .cp-pf{grid-template-columns:repeat(auto-fill,minmax(260px,1fr))}
  .cp-work{display:flex;flex-direction:column;border-radius:18px;overflow:hidden;background:var(--soft);border:1px solid var(--line);transition:transform .2s,border-color .2s}
  a.cp-work:hover{transform:translateY(-3px);border-color:color-mix(in srgb,var(--ac) 50%,var(--line))}
  .cp-work .img{aspect-ratio:16/10;background:linear-gradient(135deg,color-mix(in srgb,var(--ac) 30%,transparent),color-mix(in srgb,var(--ac2) 30%,transparent))}
  .cp-work .img img{width:100%;height:100%;object-fit:cover;display:block}
  .cp-work .t{padding:14px 16px 16px}
  .cp-work b{display:flex;align-items:center;gap:6px;font-size:15px}
  .cp-work b .cp-i{width:15px;height:15px;color:var(--ac);margin-left:auto}
  .cp-work p{margin:6px 0 0;font-size:13px;color:var(--muted);line-height:1.5}
  /* контакты и соцсети */
  .cp-contacts{display:grid;gap:10px}
  .cp-contact{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:16px;background:var(--soft);border:1px solid var(--line);min-width:0}
  a.cp-contact:hover{border-color:color-mix(in srgb,var(--ac) 50%,var(--line))}
  .cp-contact .ic{width:36px;height:36px;border-radius:11px;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--ac) 14%,transparent);color:var(--ac);flex:none}
  .cp-contact span{display:block;font-size:11.5px;color:var(--muted)}
  .cp-contact b{display:block;font-size:14.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .cp-socials{display:flex;flex-wrap:wrap;gap:10px}
  .cp-soc{display:inline-flex;align-items:center;gap:8px;padding:11px 16px;border-radius:14px;background:var(--soft);border:1px solid var(--line);font-weight:600;font-size:14px}
  .cp-soc:hover{background:color-mix(in srgb,var(--ac) 14%,transparent);border-color:color-mix(in srgb,var(--ac) 40%,var(--line))}
  .cp-soc .cp-i{color:var(--ac)}
  /* призыв */
  .cp-cta{display:flex;flex-wrap:wrap;align-items:center;gap:18px;justify-content:space-between}
  .cp-card.cp-accent{background:linear-gradient(120deg,color-mix(in srgb,var(--ac) 18%,var(--card)),color-mix(in srgb,var(--ac2) 14%,var(--card)));border-color:color-mix(in srgb,var(--ac) 30%,var(--line))}
  .cp-cta h3{margin:0;font-size:22px;line-height:1.25;letter-spacing:-.01em}
  .cp-cta p{margin:6px 0 0;color:var(--muted);max-width:560px}
  .cp-btn{display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:13px 20px;border-radius:14px;border:0;font:inherit;font-weight:700;font-size:14.5px;color:#fff;background:linear-gradient(135deg,var(--ac),var(--ac2));box-shadow:0 10px 26px -10px var(--ac);cursor:pointer;transition:transform .15s,filter .15s;white-space:nowrap}
  .cp-btn:hover{filter:brightness(1.08);transform:translateY(-1px)}
  .cp-btn[disabled]{opacity:.6;cursor:default;transform:none}
  .cp-btn.ghost{background:var(--soft);color:var(--fg);border:1px solid var(--line);box-shadow:none}
  .cp-warn{display:flex;gap:8px;margin-top:12px;font-size:12px;color:var(--muted)}
  .cp-hml{width:11px;height:11px;border-radius:3px;display:inline-block;margin:0 1px;vertical-align:-1px;background:var(--soft);outline:1px solid var(--line);outline-offset:-1px}
  .cp-hml[data-l="1"]{background:color-mix(in srgb,var(--ac) 28%,transparent)}.cp-hml[data-l="2"]{background:color-mix(in srgb,var(--ac) 50%,transparent)}.cp-hml[data-l="3"]{background:color-mix(in srgb,var(--ac) 75%,transparent)}.cp-hml[data-l="4"]{background:var(--ac)}
  .cp-foot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;margin-top:26px;padding-top:18px;border-top:1px solid var(--line);font-size:12.5px;color:var(--muted)}
  .cp-foot a{font-weight:600;color:var(--fg)}
  .cp-foot a:hover{color:var(--ac)}
  `;
  function injectCss() {
    if (document.getElementById('cpStyles')) return;
    const s = document.createElement('style');
    s.id = 'cpStyles';
    s.textContent = CSS;
    document.head.appendChild(s);
  }

  // ---------- блоки ----------
  const card = (title, body, extra = '') => `<section class="cp-card ${extra}">${title ? `<h3 class="cp-h">${esc(title)}</h3>` : ''}${body}</section>`;
  const empty = (mode, text) => (mode === 'edit' ? `<div class="cp-empty">${ico('pencil-line')}${esc(text)}</div>` : '');

  function hero(b, m, mode) {
    const d = b.data || {}, df = m.defaults || {};
    const name = d.name || df.name || 'Компания';
    const logo = url(d.logo), cover = url(d.cover);
    const s = m.stats || {};
    const chips = [];
    if (d.location) chips.push(`<span class="cp-chip">${ico('map-pin')}${esc(d.location)}</span>`);
    if (s.since) chips.push(`<span class="cp-chip">${ico('calendar')}С ${new Date(s.since).getFullYear()} года</span>`);
    if (s.editors) chips.push(`<span class="cp-chip">${ico('users')}${s.editors} ${plural(s.editors, 'человек', 'человека', 'человек')} в команде</span>`);
    if (s.done) chips.push(`<span class="cp-chip">${ico('check-check')}${fmt(s.done)} ${plural(s.done, 'задача выполнена', 'задачи выполнены', 'задач выполнено')}</span>`);
    return `<section class="cp-hero">
      <div class="cp-cover ${cover ? '' : 'cp-mesh'}">${cover ? `<img src="${esc(cover)}" alt="" referrerpolicy="no-referrer">` : ''}</div>
      <div class="cp-hbody">
        <div class="cp-logo">${logo ? `<img src="${esc(logo)}" alt="" referrerpolicy="no-referrer">` : esc(initials(name))}</div>
        <div class="cp-hname"><h1>${esc(name)}</h1>${d.tagline ? `<p>${esc(d.tagline)}</p>` : (mode === 'edit' ? '<p>Добавьте слоган: чем вы полезны клиенту</p>' : '')}</div>
        ${chips.length ? `<div class="cp-chips cp-full" style="flex-basis:100%">${chips.join('')}</div>` : ''}
      </div>
    </section>`;
  }

  function textBlock(b, m, mode, defTitle) {
    const d = b.data || {};
    if (!d.text && !d.title) return mode === 'edit' ? card(defTitle, empty(mode, 'Напишите текст в настройках блока')) : '';
    return card(defTitle, `<div class="cp-text">${d.title ? `<h2>${esc(d.title)}</h2>` : ''}${d.text ? paras(d.text) : ''}</div>`);
  }

  function kpis(b, m) {
    const s = m.stats || {}, d = b.data || {};
    const items = (d.items && d.items.length ? d.items : ['total', 'done', 'rate', 'members']).filter((k) => KPI[k]);
    const val = (k) => (k === 'rate' ? `${s.rate || 0}%` : k === 'members' ? fmt(s.editors || s.members || 0) : fmt(s[k] || 0));
    return card(d.title || 'Показатели', `<div class="cp-kpis">${items.map((k) => `<div class="cp-kpi">${ico(KPI[k][0])}<b>${val(k)}</b><span>${KPI[k][1]}</span></div>`).join('')}</div>`);
  }

  function weekLabel(i, at) {
    const d = new Date((at || Date.now()) - (11 - i) * 7 * 86400000);
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'short' }).replace('.', '');
  }
  function chart(b, m) {
    const s = m.stats || {}, d = b.data || {};
    if (d.kind === 'stages') {
      const parts = [['Новые', s.fresh || 0, 'color-mix(in srgb,var(--muted) 45%,transparent)'], ['В процессе', s.inProgress || 0, 'var(--ac2)'], ['Выполнено', s.done || 0, 'var(--ac)']];
      const total = parts.reduce((a, p) => a + p[1], 0);
      const R = 52, C = 2 * Math.PI * R;
      let off = 0;
      const arcs = total ? parts.map(([, v, col]) => { const len = (v / total) * C; const a = `<circle r="${R}" cx="75" cy="75" fill="none" stroke="${col}" stroke-width="16" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 75 75)"/>`; off += len; return a; }).join('') : '';
      const svg = `<svg viewBox="0 0 150 150" role="img" aria-label="Задачи по этапам"><circle r="${R}" cx="75" cy="75" fill="none" stroke="var(--soft)" stroke-width="16"/>${arcs}<text x="75" y="76" text-anchor="middle" class="big">${s.rate || 0}%</text><text x="75" y="94" text-anchor="middle" class="sm">выполнено</text></svg>`;
      return card(d.title || 'Задачи по этапам', `<div class="cp-donut">${svg}<div class="cp-rows">${parts.map(([l, v, col]) => `<div class="cp-row"><em style="width:10px;height:10px;border-radius:3px;background:${col}"></em>${l}<b>${fmt(v)}</b></div>`).join('')}</div></div>`);
    }
    const c = s.weeksCreated || new Array(12).fill(0), dn = s.weeksDone || new Array(12).fill(0);
    const max = Math.max(1, ...c, ...dn);
    const bars = c.map((v, i) => `<div class="cp-bar" title="${weekLabel(i, s.at)}: создано ${v}, выполнено ${dn[i]}"><div><i class="c" style="height:${(v / max) * 100}%"></i><i class="d" style="height:${(dn[i] / max) * 100}%"></i></div><span>${i % 2 ? '' : weekLabel(i, s.at)}</span></div>`).join('');
    return card(d.title || 'Темп работы по неделям', `<div class="cp-bars">${bars}</div><div class="cp-legend"><span><em style="background:color-mix(in srgb,var(--muted) 30%,transparent)"></em>Новые задачи</span><span><em style="background:var(--ac)"></em>Выполнено</span><span style="margin-left:auto">за 12 недель</span></div>`);
  }

  function heatmap(b, m) {
    const s = m.stats || {}, d = b.data || {};
    const heat = s.heat || {};
    const weeks = d.weeks === '26' ? 26 : 53;
    const DAY = 86400000;
    const end = new Date(s.at || Date.now()); end.setUTCHours(12, 0, 0, 0);
    const start = new Date(end.getTime() - (weeks * 7 - 1) * DAY);
    start.setUTCDate(start.getUTCDate() - ((start.getUTCDay() + 6) % 7));
    const vals = Object.values(heat).filter(Boolean).sort((a, b2) => a - b2);
    const q = (p) => (vals.length ? vals[Math.min(vals.length - 1, Math.floor(p * vals.length))] : 1);
    const t1 = q(0.25), t2 = q(0.5), t3 = q(0.8);
    const lvl = (n) => (!n ? 0 : n <= t1 ? 1 : n <= t2 ? 2 : n <= t3 ? 3 : 4);
    let cells = '', total = 0, days = 0;
    for (let t = start.getTime(); ; t += DAY) {
      const dt = new Date(t);
      const k = dt.toISOString().slice(0, 10);
      const n = heat[k] || 0;
      if (t > end.getTime()) { cells += '<i class="o"></i>'; if (dt.getUTCDay() === 0) break; continue; }
      total += n; if (n) days++;
      cells += `<i data-l="${lvl(n)}" title="${dt.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', timeZone: 'UTC' })}: ${n}"></i>`;
    }
    const legend = `<div class="cp-legend"><span>${fmt(total)} ${plural(total, 'действие', 'действия', 'действий')} · ${days} ${plural(days, 'активный день', 'активных дня', 'активных дней')}${s.bestStreak > 1 ? ` · лучшая серия ${s.bestStreak} ${plural(s.bestStreak, 'день', 'дня', 'дней')}` : ''}</span><span style="margin-left:auto">меньше ${[0, 1, 2, 3, 4].map((l) => `<em class="cp-hml" data-l="${l}"></em>`).join('')} больше</span></div>`;
    return card(d.title || 'Активность команды', `<div class="cp-hmwrap"><div class="cp-hm" role="img" aria-label="Активность по дням">${cells}</div></div>${legend}`);
  }

  function ava(mbr) {
    const a = url(mbr.avatar);
    return `<span class="cp-ava">${a ? `<img src="${esc(a)}" alt="" referrerpolicy="no-referrer">` : esc(initials(mbr.name))}</span>`;
  }
  function team(b, m, mode) {
    const d = b.data || {};
    const list = m.team || [];
    if (!list.length) return mode === 'edit' ? card(d.title || 'Команда', empty(mode, 'В проекте пока нет участников')) : '';
    if (d.hideNames) {
      return card(d.title || 'Команда', `<div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap"><div class="cp-stack">${list.slice(0, 12).map(ava).join('')}</div><span class="cp-muted">${list.length} ${plural(list.length, 'человек', 'человека', 'человек')} работают над проектами</span></div>`);
    }
    return card(d.title || 'Команда', `<div class="cp-team">${list.map((p) => `<div class="cp-member">${ava(p)}<div style="min-width:0"><b>${esc(p.name)}</b>${d.hideRoles ? '' : `<span class="cp-role">${ROLE[p.role] || 'Команда'}</span>`}</div></div>`).join('')}</div>`);
  }

  function portfolio(b, m, mode) {
    const d = b.data || {};
    const items = (d.items || []).filter((it) => it && (it.title || url(it.image)));
    if (!items.length) return mode === 'edit' ? card(d.title || 'Портфолио', empty(mode, 'Добавьте работы: картинка, название, ссылка')) : '';
    return card(d.title || 'Портфолио', `<div class="cp-pf">${items.map((it) => {
      const u = url(it.url), img = url(it.image);
      const inner = `<div class="img">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</div><div class="t"><b>${esc(it.title || '')}${u ? ico('arrow-up-right') : ''}</b>${it.text ? `<p>${esc(it.text)}</p>` : ''}</div>`;
      return u ? `<a class="cp-work" href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow">${inner}</a>` : `<div class="cp-work">${inner}</div>`;
    }).join('')}</div>`);
  }

  function contacts(b, m, mode) {
    const d = b.data || {};
    const rows = [];
    if (d.email && /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(d.email)) rows.push(['mail', 'Почта', d.email, `mailto:${d.email}`]);
    if (d.phone) { const tel = String(d.phone).replace(/[^\d+]/g, ''); rows.push(['phone', 'Телефон', d.phone, tel ? `tel:${tel}` : '']); }
    const site = url(d.site);
    if (site) rows.push(['globe', 'Сайт', site.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, ''), site]);
    if (d.address) rows.push(['map-pin', 'Адрес', d.address, '']);
    if (!rows.length) return mode === 'edit' ? card(d.title || 'Контакты', empty(mode, 'Укажите почту, телефон, сайт или адрес')) : '';
    return card(d.title || 'Контакты', `<div class="cp-contacts">${rows.map(([ic, label, val, href]) => {
      const inner = `<span class="ic">${ico(ic)}</span><div style="min-width:0"><span>${label}</span><b>${esc(val)}</b></div>`;
      return href ? `<a class="cp-contact" href="${esc(href)}" ${href.startsWith('https:') ? 'target="_blank" rel="noopener noreferrer nofollow"' : ''}>${inner}</a>` : `<div class="cp-contact">${inner}</div>`;
    }).join('')}</div>`);
  }

  function socials(b, m, mode) {
    const d = b.data || {};
    const items = (d.items || []).filter((it) => it && url(it.url));
    if (!items.length) return mode === 'edit' ? card(d.title || 'Мы в соцсетях', empty(mode, 'Добавьте ссылки на соцсети')) : '';
    return card(d.title || 'Мы в соцсетях', `<div class="cp-socials">${items.map((it) => { const s = SOCIAL[it.kind] || SOCIAL.website; return `<a class="cp-soc" href="${esc(url(it.url))}" target="_blank" rel="noopener noreferrer nofollow">${ico(s[0])}${s[1]}</a>`; }).join('')}</div>`);
  }

  function access(b, m, mode) {
    const d = b.data || {};
    return card('', `<div class="cp-cta"><div><h3>${esc(d.title || 'Хотите видеть ход работы?')}</h3><p>${esc(d.text || 'Оставьте заявку — после одобрения вы сможете смотреть доску проекта в Blocko в режиме просмотра.')}</p></div>
      <button type="button" class="cp-btn" data-cp-action="access" ${mode === 'edit' ? 'tabindex="-1"' : ''}>${ico('key-round')}${esc(d.button || 'Запросить доступ')}</button></div>`, 'cp-accent');
  }

  function boardlink(b, m, mode) {
    const d = b.data || {};
    const href = url(d.joinUrl || m.joinUrl);
    return card('', `<div class="cp-cta"><div><h3>${esc(d.title || 'Ход работы онлайн')}</h3><p>${esc(d.text || 'Откройте доску проекта в Blocko и следите за задачами в реальном времени.')}</p></div>
      ${href ? `<a class="cp-btn" href="${esc(href)}" target="_blank" rel="noopener" ${mode === 'edit' ? 'tabindex="-1"' : ''}>${ico('kanban-square')}Открыть доску</a>` : ''}</div>
      ${mode === 'edit' ? `<div class="cp-warn">${ico('alert-triangle')}Любой, у кого есть эта страница, сможет войти зрителем и увидеть задачи проекта.</div>` : ''}`, 'cp-accent');
  }

  const RENDER = {
    hero, kpis, chart, heatmap, team, portfolio, contacts, socials, access, boardlink,
    about: (b, m, mode) => textBlock(b, m, mode, 'О компании'),
    text: (b, m, mode) => textBlock(b, m, mode, ''),
  };

  /** HTML одного блока (без обёртки ячейки) */
  function blockHtml(block, model, mode = 'public') {
    const fn = RENDER[block && block.type];
    return fn ? fn(block, model || {}, mode) : '';
  }
  const cellClass = (block) => (block.type === 'hero' || block.w !== 'half' ? 'cp-full' : '');

  function rootAttrs(model) {
    const ac = ACCENTS[model.accent] || ACCENTS.blue;
    return `data-theme="${model.theme === 'classic' ? 'classic' : 'modern'}" style="--ac:${ac[0]};--ac2:${ac[1]}"`;
  }

  /** Вся страница профиля */
  function render(model, opts = {}) {
    injectCss();
    const mode = opts.mode || 'public';
    const cells = (model.blocks || []).map((b) => { const h = blockHtml(b, model, mode); return h ? `<div class="${cellClass(b)}">${h}</div>` : ''; }).join('');
    const foot = `<footer class="cp-foot cp-full"><span>Статистика обновляется автоматически · без деталей задач</span><span>Профиль создан в <a href="https://blocko.cloud" target="_blank" rel="noopener">Blocko</a></span></footer>`;
    return `<div class="cp" ${rootAttrs(model)}><div class="cp-wrap"><div class="cp-grid">${cells}${foot}</div></div></div>`;
  }

  global.BlockoCompany = { ACCENTS, KPI, SOCIAL, render, blockHtml, cellClass, rootAttrs, url, esc, injectCss };
})(window);
