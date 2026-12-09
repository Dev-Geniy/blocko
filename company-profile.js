/* Профиль компании: отрисовка блоков (конструктор и публичная страница рисуют одинаково).
   model = { theme, accent, style: { bg, cards, radius, font, motion }, blocks: [{ id, type, w, data }], stats, team, defaults, joinUrl }
   Все тексты экранируются, картинки и ссылки — только https (почта и телефон — mailto:/tel: из проверенных полей).
   Стили свои (префикс cp-), не зависят от Tailwind. Адаптив — по ширине страницы (container queries),
   поэтому предпросмотр «телефон» в конструкторе показывает настоящую мобильную вёрстку. */
(function (global) {
  'use strict';

  const ACCENTS = {
    blue: ['#3b82f6', '#6366f1'], violet: ['#8b5cf6', '#d946ef'], emerald: ['#10b981', '#14b8a6'],
    orange: ['#f97316', '#f59e0b'], rose: ['#f43f5e', '#ec4899'], slate: ['#64748b', '#334155'],
  };
  const THEMES = {
    modern: ['Современный', 'Тёмный, со свечением акцента'],
    classic: ['Деловой', 'Светлый, строгие заголовки'],
    glass: ['Стекло', 'Цветной фон и матовые карточки'],
    minimal: ['Минимал', 'Белый, много воздуха, без лишнего'],
  };
  const STYLE_OPTS = {
    bg: [['glow', 'Свечение'], ['mesh', 'Живой градиент'], ['grid', 'Точечная сетка'], ['plain', 'Без эффекта']],
    cards: [['solid', 'Плотные'], ['glass', 'Матовое стекло'], ['outline', 'Контур'], ['elevated', 'С тенью']],
    radius: [['soft', 'Мягкие'], ['round', 'Круглые'], ['sharp', 'Строгие']],
    font: [['sans', 'Гротеск'], ['serif', 'С засечками']],
    motion: [['on', 'Включены'], ['off', 'Выключены']],
  };
  const DEFAULT_STYLE = { bg: 'glow', cards: 'solid', radius: 'soft', font: 'sans', motion: 'on' };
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
  const SERVICE_ICONS = ['sparkles', 'code', 'palette', 'megaphone', 'trending-up', 'search', 'shopping-cart', 'smartphone', 'camera', 'pen-tool', 'bot', 'settings', 'headphones', 'shield-check', 'rocket', 'briefcase'];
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
  const HEX = /^#[0-9a-f]{6}$/i;
  function accentPair(a) {
    if (ACCENTS[a]) return ACCENTS[a];
    if (HEX.test(String(a || ''))) return [a, `color-mix(in oklab,${a} 62%,#8b5cf6)`];
    return ACCENTS.blue;
  }
  const styleOf = (m) => { const s = (m && m.style) || {}; const o = {}; for (const k of Object.keys(DEFAULT_STYLE)) o[k] = STYLE_OPTS[k].some(([v]) => v === s[k]) ? s[k] : DEFAULT_STYLE[k]; return o; };

  // ---------- стили ----------
  const CSS = `
  .cp{--ac:#3b82f6;--ac2:#6366f1;--bg:#07090f;--card:#0e121a;--glass:rgba(255,255,255,.05);--line:rgba(255,255,255,.08);--fg:#f1f5f9;--muted:#94a3b8;--soft:rgba(255,255,255,.05);--shadow:0 30px 60px -30px rgba(0,0,0,.7);
    --r:24px;--r2:16px;--hfont:Inter,system-ui,-apple-system,'Segoe UI',sans-serif;
    position:relative;background:var(--bg);color:var(--fg);font:15px/1.55 Inter,system-ui,-apple-system,'Segoe UI',sans-serif;-webkit-font-smoothing:antialiased;isolation:isolate;overflow:hidden;container-type:inline-size;min-height:100%}
  .cp[data-theme=classic]{--bg:#f4f5f7;--card:#fff;--glass:rgba(255,255,255,.62);--line:#e2e5ea;--fg:#0f172a;--muted:#5b6476;--soft:#f2f4f7;--shadow:0 24px 48px -28px rgba(15,23,42,.28)}
  .cp[data-theme=minimal]{--bg:#fff;--card:#fff;--glass:rgba(255,255,255,.7);--line:#ececef;--fg:#0b0b0f;--muted:#6b7280;--soft:#f6f6f8;--shadow:0 24px 48px -30px rgba(0,0,0,.18)}
  .cp[data-theme=glass]{--bg:#0b1020;--card:rgba(255,255,255,.1);--glass:rgba(255,255,255,.1);--line:rgba(255,255,255,.18);--fg:#fff;--muted:rgba(255,255,255,.72);--soft:rgba(255,255,255,.08);
    background:linear-gradient(150deg,color-mix(in oklab,var(--ac) 70%,#0b1020) 0%,#0b1020 55%,color-mix(in oklab,var(--ac2) 60%,#0b1020) 100%)}
  .cp[data-radius=round]{--r:32px;--r2:22px}.cp[data-radius=sharp]{--r:10px;--r2:8px}
  .cp[data-font=serif]{--hfont:'Iowan Old Style','Palatino Linotype',Georgia,'Times New Roman',serif}
  .cp *{box-sizing:border-box}
  .cp a{color:inherit;text-decoration:none}
  .cp ::selection{background:color-mix(in srgb,var(--ac) 35%,transparent)}
  /* фон страницы */
  .cp-fx{position:absolute;inset:0;z-index:-1;pointer-events:none;overflow:hidden}
  .cp[data-bg=glow] .cp-fx::before{content:"";position:absolute;inset:-10% -10% auto;height:720px;background:radial-gradient(55% 60% at 25% 0%,color-mix(in srgb,var(--ac) 28%,transparent),transparent 70%),radial-gradient(45% 50% at 85% 8%,color-mix(in srgb,var(--ac2) 22%,transparent),transparent 70%)}
  .cp[data-theme=classic][data-bg=glow] .cp-fx::before,.cp[data-theme=minimal][data-bg=glow] .cp-fx::before{opacity:.55}
  .cp-fx i{position:absolute;border-radius:50%;filter:blur(70px);opacity:.5;display:none}
  .cp[data-bg=mesh] .cp-fx i{display:block}
  .cp-fx i:nth-child(1){width:46%;aspect-ratio:1;left:-8%;top:-6%;background:var(--ac)}
  .cp-fx i:nth-child(2){width:40%;aspect-ratio:1;right:-6%;top:18%;background:var(--ac2)}
  .cp-fx i:nth-child(3){width:38%;aspect-ratio:1;left:30%;top:55%;background:color-mix(in oklab,var(--ac) 50%,var(--ac2))}
  .cp[data-theme=classic] .cp-fx i,.cp[data-theme=minimal] .cp-fx i{opacity:.18}
  .cp[data-motion=on] .cp-fx i{animation:cpDrift 22s ease-in-out infinite alternate}
  .cp[data-motion=on] .cp-fx i:nth-child(2){animation-duration:27s;animation-delay:-6s}
  .cp[data-motion=on] .cp-fx i:nth-child(3){animation-duration:31s;animation-delay:-12s}
  @keyframes cpDrift{0%{transform:translate(0,0) scale(1)}50%{transform:translate(6%,4%) scale(1.12)}100%{transform:translate(-4%,8%) scale(.94)}}
  .cp[data-bg=grid] .cp-fx::before{content:"";position:absolute;inset:0;background-image:radial-gradient(color-mix(in srgb,var(--fg) 16%,transparent) 1px,transparent 1.4px);background-size:22px 22px;-webkit-mask-image:linear-gradient(to bottom,#000,transparent 85%);mask-image:linear-gradient(to bottom,#000,transparent 85%)}
  .cp[data-bg=grid] .cp-fx::after{content:"";position:absolute;inset:-10% 0 auto;height:520px;background:radial-gradient(50% 60% at 50% 0%,color-mix(in srgb,var(--ac) 16%,transparent),transparent 70%)}
  /* сетка */
  .cp-wrap{max-width:1080px;margin:0 auto;padding:32px 22px 44px}
  .cp-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:18px}
  .cp-grid>*{min-width:0}
  .cp-full{grid-column:1/-1}
  /* карточки */
  .cp-card{position:relative;height:100%;background:var(--card);border:1px solid var(--line);border-radius:var(--r);padding:26px;overflow:hidden;transition:transform .35s cubic-bezier(.2,.7,.2,1),box-shadow .35s,border-color .35s}
  .cp[data-cards=glass] .cp-card,.cp[data-theme=glass] .cp-card{background:var(--glass);backdrop-filter:blur(20px) saturate(150%);-webkit-backdrop-filter:blur(20px) saturate(150%);box-shadow:inset 0 1px 0 rgba(255,255,255,.08)}
  .cp[data-cards=outline] .cp-card{background:transparent}
  .cp[data-cards=elevated] .cp-card{border-color:transparent;box-shadow:var(--shadow)}
  .cp[data-theme=classic][data-cards=solid] .cp-card{box-shadow:0 1px 2px rgba(15,23,42,.04),0 10px 28px -16px rgba(15,23,42,.12)}
  .cp[data-motion=on] .cp-card:hover{transform:translateY(-3px);border-color:color-mix(in srgb,var(--ac) 28%,var(--line))}
  .cp-card.cp-hl,.cp-card.cp-accent{background:linear-gradient(125deg,color-mix(in srgb,var(--ac) 20%,var(--card)),color-mix(in srgb,var(--ac2) 14%,var(--card)));border-color:color-mix(in srgb,var(--ac) 32%,var(--line))}
  .cp-card.cp-hl::after,.cp-card.cp-accent::after{content:"";position:absolute;right:-60px;top:-60px;width:220px;height:220px;border-radius:50%;background:radial-gradient(closest-side,color-mix(in srgb,var(--ac) 35%,transparent),transparent);pointer-events:none}
  .cp-h{display:flex;align-items:center;gap:10px;margin:0 0 18px;font-size:11.5px;font-weight:800;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
  .cp-h::before{content:"";width:18px;height:2px;border-radius:2px;background:linear-gradient(90deg,var(--ac),var(--ac2));flex:none}
  .cp-i{width:18px;height:18px;flex:none;stroke-width:2}
  .cp-muted{color:var(--muted)}
  .cp-text p{margin:0 0 12px;font-size:16px;line-height:1.75;color:color-mix(in srgb,var(--fg) 86%,var(--muted))}
  .cp-text p:last-child{margin:0}
  .cp-text h2{margin:0 0 14px;font:800 clamp(22px,3.2cqi,30px)/1.2 var(--hfont);letter-spacing:-.02em}
  .cp[data-font=serif] .cp-text h2{font-weight:600;letter-spacing:-.01em}
  .cp-empty{display:flex;align-items:center;gap:10px;padding:18px;border:1.5px dashed var(--line);border-radius:var(--r2);color:var(--muted);font-size:13px}
  /* шапка */
  .cp-hero{position:relative;border-radius:calc(var(--r) + 4px);overflow:hidden;border:1px solid var(--line);background:var(--card)}
  .cp[data-cards=glass] .cp-hero,.cp[data-theme=glass] .cp-hero{background:var(--glass);backdrop-filter:blur(20px) saturate(150%);-webkit-backdrop-filter:blur(20px) saturate(150%)}
  .cp[data-cards=elevated] .cp-hero{border-color:transparent;box-shadow:var(--shadow)}
  .cp-cover{position:relative;height:240px;background:linear-gradient(120deg,var(--ac),var(--ac2));overflow:hidden}
  .cp-cover img{width:100%;height:100%;object-fit:cover;display:block}
  .cp[data-motion=on] .cp-cover img{animation:cpZoom 18s ease-out both}
  @keyframes cpZoom{from{transform:scale(1.08)}to{transform:scale(1)}}
  .cp-cover::after{content:"";position:absolute;inset:0;background:linear-gradient(to top,rgba(0,0,0,.4),transparent 60%)}
  .cp-cover.cp-mesh::before{content:"";position:absolute;inset:0;background:radial-gradient(40% 70% at 20% 20%,rgba(255,255,255,.35),transparent 60%),radial-gradient(40% 60% at 90% 80%,rgba(0,0,0,.25),transparent 60%)}
  .cp-hbody{position:relative;padding:0 30px 28px;display:flex;flex-wrap:wrap;align-items:flex-end;gap:20px}
  .cp-logo{width:100px;height:100px;margin-top:-50px;border-radius:calc(var(--r2) + 10px);border:4px solid var(--bg);overflow:hidden;flex:none;display:flex;align-items:center;justify-content:center;font:800 34px var(--hfont);color:#fff;background:linear-gradient(135deg,var(--ac),var(--ac2));box-shadow:0 14px 34px -12px rgba(0,0,0,.5);position:relative;z-index:1}
  .cp[data-theme=classic] .cp-logo,.cp[data-theme=minimal] .cp-logo{border-color:#fff}
  .cp[data-theme=glass] .cp-logo{border-color:rgba(255,255,255,.25)}
  .cp-logo img{width:100%;height:100%;object-fit:cover;background:#fff}
  .cp-hname{min-width:0;flex:1 1 300px;padding-top:16px}
  .cp-hname h1{margin:0;font:800 clamp(28px,4.6cqi,44px)/1.06 var(--hfont);letter-spacing:-.03em}
  .cp[data-font=serif] .cp-hname h1{font-weight:700;letter-spacing:-.015em}
  .cp-hname p{margin:10px 0 0;font-size:17px;line-height:1.5;color:var(--muted);max-width:620px}
  .cp-hactions{display:flex;gap:10px;flex-wrap:wrap}
  .cp-chips{display:flex;flex-wrap:wrap;gap:8px;flex-basis:100%}
  .cp-chip{display:inline-flex;align-items:center;gap:7px;padding:7px 13px;border-radius:999px;background:var(--soft);border:1px solid var(--line);font-size:12.5px;font-weight:600;color:var(--fg)}
  .cp-chip .cp-i{width:14px;height:14px;color:var(--ac)}
  .cp-hero[data-layout=center] .cp-hbody{flex-direction:column;align-items:center;text-align:center}
  .cp-hero[data-layout=center] .cp-hname{flex:none;padding-top:4px}
  .cp-hero[data-layout=center] .cp-hname p{margin-left:auto;margin-right:auto}
  .cp-hero[data-layout=center] .cp-chips,.cp-hero[data-layout=center] .cp-hactions{justify-content:center}
  .cp-hero[data-layout=overlay]{min-height:440px;display:flex;flex-direction:column;justify-content:flex-end;color:#fff}
  .cp-hero[data-layout=overlay] .cp-cover{position:absolute;inset:0;height:auto}
  .cp-hero[data-layout=overlay] .cp-cover::after{background:linear-gradient(to top,rgba(3,7,18,.88) 0%,rgba(3,7,18,.45) 45%,rgba(3,7,18,.1) 100%)}
  .cp-hero[data-layout=overlay] .cp-hbody{padding:28px 34px 32px;align-items:flex-end}
  .cp-hero[data-layout=overlay] .cp-logo{margin-top:0;width:84px;height:84px;border-color:rgba(255,255,255,.22)}
  .cp-hero[data-layout=overlay] .cp-hname p{color:rgba(255,255,255,.82)}
  .cp-hero[data-layout=overlay] .cp-chip{background:rgba(255,255,255,.12);border-color:rgba(255,255,255,.18);color:#fff;backdrop-filter:blur(10px)}
  .cp-hero[data-layout=overlay] .cp-chip .cp-i{color:#fff}
  /* кнопки */
  .cp-btn{position:relative;display:inline-flex;align-items:center;justify-content:center;gap:8px;padding:13px 20px;border-radius:calc(var(--r2) - 2px);border:0;font:inherit;font-weight:700;font-size:14.5px;color:#fff;background:linear-gradient(135deg,var(--ac),var(--ac2));box-shadow:0 12px 28px -12px var(--ac);cursor:pointer;transition:transform .2s,filter .2s,box-shadow .2s;white-space:nowrap;overflow:hidden}
  .cp-btn::after{content:"";position:absolute;inset:0;background:linear-gradient(105deg,transparent 35%,rgba(255,255,255,.35) 50%,transparent 65%);transform:translateX(-120%)}
  .cp[data-motion=on] .cp-btn:hover::after{transition:transform .7s;transform:translateX(120%)}
  .cp-btn:hover{filter:brightness(1.07);transform:translateY(-1px);box-shadow:0 16px 34px -12px var(--ac)}
  .cp-btn[disabled]{opacity:.6;cursor:default;transform:none}
  .cp-btn.ghost{background:var(--soft);color:var(--fg);border:1px solid var(--line);box-shadow:none}
  .cp-hero[data-layout=overlay] .cp-btn.ghost{background:rgba(255,255,255,.14);color:#fff;border-color:rgba(255,255,255,.22);backdrop-filter:blur(10px)}
  /* показатели */
  .cp-kpis{display:grid;grid-template-columns:repeat(auto-fit,minmax(150px,1fr));gap:12px}
  .cp-kpi{position:relative;padding:18px;border-radius:var(--r2);background:var(--soft);border:1px solid var(--line);overflow:hidden}
  .cp-kpi .ic{width:34px;height:34px;border-radius:11px;display:flex;align-items:center;justify-content:center;color:var(--ac);background:color-mix(in srgb,var(--ac) 14%,transparent)}
  .cp-kpi b{display:block;margin-top:14px;font:800 34px/1 var(--hfont);letter-spacing:-.03em;font-variant-numeric:tabular-nums}
  .cp-kpi span{display:block;margin-top:7px;font-size:12.5px;color:var(--muted)}
  .cp-kpi .bar{margin-top:12px;height:5px;border-radius:9px;background:color-mix(in srgb,var(--muted) 18%,transparent);overflow:hidden}
  .cp-kpi .bar i{display:block;height:100%;border-radius:9px;background:linear-gradient(90deg,var(--ac),var(--ac2));transform-origin:left}
  /* услуги */
  .cp-svc{display:grid;grid-template-columns:repeat(auto-fit,minmax(220px,1fr));gap:12px}
  .cp-sv{position:relative;padding:20px;border-radius:var(--r2);background:var(--soft);border:1px solid var(--line);transition:border-color .3s,transform .3s}
  .cp[data-motion=on] .cp-sv:hover{transform:translateY(-2px);border-color:color-mix(in srgb,var(--ac) 40%,var(--line))}
  .cp-sv .ic{width:42px;height:42px;border-radius:13px;display:flex;align-items:center;justify-content:center;color:#fff;background:linear-gradient(135deg,var(--ac),var(--ac2));box-shadow:0 10px 22px -12px var(--ac)}
  .cp-sv b{display:block;margin-top:14px;font:700 16px/1.3 var(--hfont)}
  .cp-sv p{margin:6px 0 0;font-size:13.5px;line-height:1.55;color:var(--muted)}
  .cp-sv em{display:inline-block;margin-top:12px;padding:4px 10px;border-radius:999px;font-style:normal;font-size:12px;font-weight:700;color:var(--ac);background:color-mix(in srgb,var(--ac) 12%,transparent)}
  .cp[data-theme=glass] .cp-sv em{color:#fff;background:rgba(255,255,255,.16)}
  /* диаграммы */
  .cp-bars{display:flex;align-items:flex-end;gap:8px;height:180px;padding-top:8px}
  .cp-bar{flex:1;display:flex;flex-direction:column;align-items:center;gap:6px;height:100%;justify-content:flex-end}
  .cp-bar div{width:100%;display:flex;gap:3px;align-items:flex-end;height:100%}
  .cp-bar i{flex:1;border-radius:7px 7px 3px 3px;min-height:3px;transform-origin:bottom}
  .cp-bar i.c{background:color-mix(in srgb,var(--muted) 28%,transparent)}
  .cp-bar i.d{background:linear-gradient(to top,var(--ac),var(--ac2))}
  .cp-bar span{font-size:10.5px;color:var(--muted);white-space:nowrap}
  .cp-legend{display:flex;flex-wrap:wrap;align-items:center;gap:14px;margin-top:16px;font-size:12.5px;color:var(--muted)}
  .cp-legend span{display:inline-flex;align-items:center;gap:6px}
  .cp-legend em{width:10px;height:10px;border-radius:3px;display:inline-block}
  .cp-donut{display:flex;align-items:center;gap:26px;flex-wrap:wrap}
  .cp-donut svg{width:160px;height:160px;flex:none}
  .cp-donut .big{font:800 26px var(--hfont);fill:var(--fg)}
  .cp-donut .sm{font-size:10px;fill:var(--muted)}
  .cp-rows{display:grid;gap:12px;flex:1;min-width:160px}
  .cp-row{display:flex;align-items:center;gap:10px;font-size:14px}
  .cp-row b{margin-left:auto;font-variant-numeric:tabular-nums}
  /* активность */
  .cp-hm{display:grid;grid-auto-flow:column;grid-template-rows:repeat(7,var(--c));grid-auto-columns:var(--c);gap:3px;--c:11px}
  .cp-full .cp-hm{--c:14px}
  .cp-hm i,.cp-hml{width:var(--c);height:var(--c);border-radius:3px;background:var(--soft);outline:1px solid var(--line);outline-offset:-1px}
  .cp-hml{--c:11px;display:inline-block;margin:0 1px;vertical-align:-1px}
  .cp-hm i[data-l="1"],.cp-hml[data-l="1"]{background:color-mix(in srgb,var(--ac) 28%,transparent)}
  .cp-hm i[data-l="2"],.cp-hml[data-l="2"]{background:color-mix(in srgb,var(--ac) 50%,transparent)}
  .cp-hm i[data-l="3"],.cp-hml[data-l="3"]{background:color-mix(in srgb,var(--ac) 75%,transparent)}
  .cp-hm i[data-l="4"],.cp-hml[data-l="4"]{background:var(--ac);box-shadow:0 0 10px -2px var(--ac)}
  .cp-hm i.o{visibility:hidden}
  .cp-hmwrap{overflow-x:auto;padding-bottom:4px;direction:rtl;scrollbar-width:thin}
  .cp-hmwrap>*{direction:ltr}
  /* команда */
  .cp-team{display:grid;grid-template-columns:repeat(auto-fill,minmax(160px,1fr));gap:12px}
  .cp-member{display:flex;align-items:center;gap:11px;padding:11px;border-radius:var(--r2);background:var(--soft);border:1px solid var(--line);min-width:0}
  .cp-ava{width:44px;height:44px;border-radius:50%;flex:none;overflow:hidden;display:flex;align-items:center;justify-content:center;font-weight:700;font-size:14px;color:#fff;background:linear-gradient(135deg,var(--ac),var(--ac2))}
  .cp-ava img{width:100%;height:100%;object-fit:cover}
  .cp-member b{display:block;font-size:14px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .cp-member .cp-role{display:block;font-size:12px;color:var(--muted)}
  .cp-stack{display:flex;align-items:center}
  .cp-stack .cp-ava{margin-left:-10px;border:3px solid var(--bg)}
  .cp-stack .cp-ava:first-child{margin-left:0}
  /* портфолио */
  .cp-pf{display:grid;grid-template-columns:repeat(auto-fill,minmax(220px,1fr));gap:14px}
  .cp-full .cp-pf{grid-template-columns:repeat(auto-fill,minmax(260px,1fr))}
  .cp-work{display:flex;flex-direction:column;border-radius:var(--r2);overflow:hidden;background:var(--soft);border:1px solid var(--line);transition:transform .35s cubic-bezier(.2,.7,.2,1),border-color .3s,box-shadow .35s}
  .cp-work .img{position:relative;aspect-ratio:16/10;overflow:hidden;background:linear-gradient(135deg,color-mix(in srgb,var(--ac) 30%,transparent),color-mix(in srgb,var(--ac2) 30%,transparent))}
  .cp-work .img img{width:100%;height:100%;object-fit:cover;display:block;transition:transform .6s cubic-bezier(.2,.7,.2,1)}
  .cp[data-motion=on] a.cp-work:hover{transform:translateY(-4px);box-shadow:var(--shadow);border-color:color-mix(in srgb,var(--ac) 45%,var(--line))}
  .cp[data-motion=on] a.cp-work:hover .img img{transform:scale(1.06)}
  .cp-work .t{padding:15px 17px 17px}
  .cp-work b{display:flex;align-items:center;gap:6px;font:700 15px/1.35 var(--hfont)}
  .cp-work b .cp-i{width:16px;height:16px;color:var(--ac);margin-left:auto;transition:transform .3s}
  a.cp-work:hover b .cp-i{transform:translate(2px,-2px)}
  .cp-work p{margin:6px 0 0;font-size:13px;color:var(--muted);line-height:1.5}
  /* контакты и соцсети */
  .cp-contacts{display:grid;gap:10px}
  .cp-contact{display:flex;align-items:center;gap:12px;padding:12px 14px;border-radius:var(--r2);background:var(--soft);border:1px solid var(--line);min-width:0;transition:border-color .25s,transform .25s}
  a.cp-contact:hover{border-color:color-mix(in srgb,var(--ac) 50%,var(--line))}
  .cp[data-motion=on] a.cp-contact:hover{transform:translateX(3px)}
  .cp-contact .ic{width:38px;height:38px;border-radius:12px;display:flex;align-items:center;justify-content:center;background:color-mix(in srgb,var(--ac) 14%,transparent);color:var(--ac);flex:none}
  .cp-contact .lbl{display:block;font-size:11.5px;color:var(--muted)}
  .cp-contact b{display:block;font-size:14.5px;font-weight:600;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
  .cp-socials{display:flex;flex-wrap:wrap;gap:10px}
  .cp-soc{display:inline-flex;align-items:center;gap:8px;padding:11px 16px;border-radius:calc(var(--r2) - 2px);background:var(--soft);border:1px solid var(--line);font-weight:600;font-size:14px;transition:background .25s,border-color .25s,transform .25s}
  .cp-soc:hover{background:color-mix(in srgb,var(--ac) 14%,transparent);border-color:color-mix(in srgb,var(--ac) 40%,var(--line))}
  .cp[data-motion=on] .cp-soc:hover{transform:translateY(-2px)}
  .cp-soc .cp-i{color:var(--ac)}
  /* призыв */
  .cp-cta{position:relative;z-index:1;display:flex;flex-wrap:wrap;align-items:center;gap:18px;justify-content:space-between}
  .cp-cta h3{margin:0;font:800 clamp(20px,2.6cqi,26px)/1.2 var(--hfont);letter-spacing:-.02em}
  .cp-cta p{margin:8px 0 0;color:var(--muted);max-width:560px}
  .cp-warn{position:relative;z-index:1;display:flex;gap:8px;margin-top:14px;font-size:12px;color:var(--muted)}
  .cp-foot{display:flex;flex-wrap:wrap;justify-content:space-between;gap:10px;margin-top:26px;padding-top:18px;border-top:1px solid var(--line);font-size:12.5px;color:var(--muted)}
  .cp-foot a{font-weight:600;color:var(--fg)}
  .cp-foot a:hover{color:var(--ac)}
  /* появление при прокрутке (только на публичной странице) */
  .cp[data-motion=on] .cp-rv{opacity:0;transform:translateY(22px);transition:opacity .7s cubic-bezier(.2,.7,.2,1),transform .7s cubic-bezier(.2,.7,.2,1)}
  .cp[data-motion=on] .cp-rv.in{opacity:1;transform:none}
  .cp[data-motion=on] .cp-rv .cp-bar i{transform:scaleY(0);transition:transform .9s cubic-bezier(.2,.7,.2,1)}
  .cp[data-motion=on] .cp-rv.in .cp-bar i{transform:none}
  .cp[data-motion=on] .cp-rv .cp-kpi .bar i{transform:scaleX(0);transition:transform 1.2s cubic-bezier(.2,.7,.2,1) .2s}
  .cp[data-motion=on] .cp-rv.in .cp-kpi .bar i{transform:none}
  .cp[data-motion=on] .cp-rv .cp-donut circle[data-arc]{transition:stroke-dasharray 1.2s cubic-bezier(.2,.7,.2,1)}
  @media (prefers-reduced-motion:reduce){.cp *{animation:none!important;transition:none!important}.cp .cp-rv{opacity:1!important;transform:none!important}}
  /* узкая страница: телефон или половина экрана */
  @container (max-width:720px){
    .cp-grid{grid-template-columns:1fr;gap:14px}.cp-wrap{padding:14px 12px 26px}
    .cp-card{padding:20px}.cp-hbody{padding:0 18px 22px;gap:14px}
    .cp-logo{width:78px;height:78px;margin-top:-39px}.cp-cover{height:170px}
    .cp-hero[data-layout=overlay]{min-height:380px}.cp-hero[data-layout=overlay] .cp-hbody{padding:20px}
    .cp-hname{flex-basis:100%;padding-top:0}.cp-hname p{font-size:15.5px}
    .cp-full .cp-hm{--c:11px}.cp-kpi b{font-size:28px}
    .cp-cta .cp-btn,.cp-hactions .cp-btn{flex:1}
    .cp-bars{height:150px;gap:5px}.cp-bar span{font-size:9.5px}
  }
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
  const hl = (b) => (b.data && b.data.hl ? 'cp-hl' : '');
  const empty = (mode, text) => (mode === 'edit' ? `<div class="cp-empty">${ico('pencil-line')}${esc(text)}</div>` : '');

  function hero(b, m, mode) {
    const d = b.data || {}, df = m.defaults || {};
    const name = d.name || df.name || 'Компания';
    const logo = url(d.logo), cover = url(d.cover);
    const layout = ['center', 'overlay'].includes(d.layout) ? d.layout : 'split';
    const s = m.stats || {};
    const chips = [];
    if (d.location) chips.push(`<span class="cp-chip">${ico('map-pin')}${esc(d.location)}</span>`);
    if (s.since) chips.push(`<span class="cp-chip">${ico('calendar')}С ${new Date(s.since).getFullYear()} года</span>`);
    if (s.editors) chips.push(`<span class="cp-chip">${ico('users')}${s.editors} ${plural(s.editors, 'человек', 'человека', 'человек')} в команде</span>`);
    if (s.done) chips.push(`<span class="cp-chip">${ico('check-check')}${fmt(s.done)} ${plural(s.done, 'задача выполнена', 'задачи выполнены', 'задач выполнено')}</span>`);
    // Кнопки шапки: «Связаться» ведёт к контактам, вторая — к портфолио или заявке на доступ
    const has = (t) => (m.blocks || []).some((x) => x.type === t);
    const acts = [];
    if (has('contacts')) acts.push(`<a class="cp-btn" href="#cp-contacts" data-cp-scroll="contacts">${ico('message-circle')}${esc(d.cta || 'Связаться')}</a>`);
    if (has('portfolio')) acts.push(`<a class="cp-btn ghost" href="#cp-portfolio" data-cp-scroll="portfolio">${ico('images')}Портфолио</a>`);
    else if (has('access')) acts.push(`<button type="button" class="cp-btn ghost" data-cp-action="access">${ico('key-round')}Ход работы</button>`);
    return `<section class="cp-hero" data-layout="${layout}">
      <div class="cp-cover ${cover ? '' : 'cp-mesh'}">${cover ? `<img src="${esc(cover)}" alt="" referrerpolicy="no-referrer">` : ''}</div>
      <div class="cp-hbody">
        <div class="cp-logo">${logo ? `<img src="${esc(logo)}" alt="" referrerpolicy="no-referrer">` : esc(initials(name))}</div>
        <div class="cp-hname"><h1>${esc(name)}</h1>${d.tagline ? `<p>${esc(d.tagline)}</p>` : (mode === 'edit' ? '<p>Добавьте слоган: чем вы полезны клиенту</p>' : '')}</div>
        ${acts.length ? `<div class="cp-hactions">${acts.join('')}</div>` : ''}
        ${chips.length ? `<div class="cp-chips">${chips.join('')}</div>` : ''}
      </div>
    </section>`;
  }

  function textBlock(b, m, mode, defTitle) {
    const d = b.data || {};
    if (!d.text && !d.title) return mode === 'edit' ? card(defTitle, empty(mode, 'Напишите текст в настройках блока'), hl(b)) : '';
    return card(defTitle, `<div class="cp-text">${d.title ? `<h2>${esc(d.title)}</h2>` : ''}${d.text ? paras(d.text) : ''}</div>`, hl(b));
  }

  function kpis(b, m) {
    const s = m.stats || {}, d = b.data || {};
    const items = (d.items && d.items.length ? d.items : ['total', 'done', 'rate', 'members']).filter((k) => KPI[k]);
    const num = (k) => (k === 'members' ? (s.editors || s.members || 0) : (s[k] || 0));
    return card(d.title || 'Показатели', `<div class="cp-kpis">${items.map((k) => {
      const n = num(k);
      const shown = k === 'rate' ? `${n}%` : fmt(n);
      const bar = k === 'rate' ? `<div class="bar"><i style="width:${Math.min(100, n)}%"></i></div>` : '';
      return `<div class="cp-kpi"><span class="ic">${ico(KPI[k][0])}</span><b data-count="${Number(n) || 0}" data-suffix="${k === 'rate' ? '%' : ''}">${shown}</b><span>${KPI[k][1]}</span>${bar}</div>`;
    }).join('')}</div>`, hl(b));
  }

  function services(b, m, mode) {
    const d = b.data || {};
    const items = (d.items || []).filter((it) => it && it.title);
    if (!items.length) return mode === 'edit' ? card(d.title || 'Услуги', empty(mode, 'Добавьте услуги: значок, название, описание и цену'), hl(b)) : '';
    return card(d.title || 'Услуги', `<div class="cp-svc">${items.map((it) => `<div class="cp-sv"><span class="ic">${ico(SERVICE_ICONS.includes(it.icon) ? it.icon : 'sparkles', '')}</span><b>${esc(it.title)}</b>${it.text ? `<p>${esc(it.text)}</p>` : ''}${it.price ? `<em>${esc(it.price)}</em>` : ''}</div>`).join('')}</div>`, hl(b));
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
      const R = 56, C = 2 * Math.PI * R;
      let off = 0;
      const arcs = total ? parts.map(([, v, col]) => { const len = (v / total) * C; const a = `<circle data-arc r="${R}" cx="80" cy="80" fill="none" stroke="${col}" stroke-width="16" stroke-linecap="butt" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-off).toFixed(2)}" transform="rotate(-90 80 80)"/>`; off += len; return a; }).join('') : '';
      const svg = `<svg viewBox="0 0 160 160" role="img" aria-label="Задачи по этапам"><circle r="${R}" cx="80" cy="80" fill="none" stroke="var(--soft)" stroke-width="16"/>${arcs}<text x="80" y="81" text-anchor="middle" class="big">${s.rate || 0}%</text><text x="80" y="100" text-anchor="middle" class="sm">выполнено</text></svg>`;
      return card(d.title || 'Задачи по этапам', `<div class="cp-donut">${svg}<div class="cp-rows">${parts.map(([l, v, col]) => `<div class="cp-row"><em style="width:10px;height:10px;border-radius:3px;background:${col}"></em>${l}<b>${fmt(v)}</b></div>`).join('')}</div></div>`, hl(b));
    }
    const c = s.weeksCreated || new Array(12).fill(0), dn = s.weeksDone || new Array(12).fill(0);
    const max = Math.max(1, ...c, ...dn);
    const bars = c.map((v, i) => `<div class="cp-bar" title="${weekLabel(i, s.at)}: создано ${v}, выполнено ${dn[i]}"><div><i class="c" style="height:${(v / max) * 100}%;transition-delay:${i * 40}ms"></i><i class="d" style="height:${(dn[i] / max) * 100}%;transition-delay:${i * 40 + 80}ms"></i></div><span>${i % 2 ? '&nbsp;' : weekLabel(i, s.at)}</span></div>`).join('');
    return card(d.title || 'Темп работы по неделям', `<div class="cp-bars">${bars}</div><div class="cp-legend"><span><em style="background:color-mix(in srgb,var(--muted) 30%,transparent)"></em>Новые задачи</span><span><em style="background:var(--ac)"></em>Выполнено</span><span style="margin-left:auto">за 12 недель</span></div>`, hl(b));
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
    return card(d.title || 'Активность команды', `<div class="cp-hmwrap"><div class="cp-hm" role="img" aria-label="Активность по дням">${cells}</div></div>${legend}`, hl(b));
  }

  function ava(mbr) {
    const a = url(mbr.avatar);
    return `<span class="cp-ava">${a ? `<img src="${esc(a)}" alt="" referrerpolicy="no-referrer">` : esc(initials(mbr.name))}</span>`;
  }
  function team(b, m, mode) {
    const d = b.data || {};
    const list = m.team || [];
    if (!list.length) return mode === 'edit' ? card(d.title || 'Команда', empty(mode, 'В проекте пока нет участников'), hl(b)) : '';
    if (d.hideNames) {
      return card(d.title || 'Команда', `<div style="display:flex;align-items:center;gap:14px;flex-wrap:wrap"><div class="cp-stack">${list.slice(0, 12).map(ava).join('')}</div><span class="cp-muted">${list.length} ${plural(list.length, 'человек', 'человека', 'человек')} работают над проектами</span></div>`, hl(b));
    }
    return card(d.title || 'Команда', `<div class="cp-team">${list.map((p) => `<div class="cp-member">${ava(p)}<div style="min-width:0"><b>${esc(p.name)}</b>${d.hideRoles ? '' : `<span class="cp-role">${ROLE[p.role] || 'Команда'}</span>`}</div></div>`).join('')}</div>`, hl(b));
  }

  function portfolio(b, m, mode) {
    const d = b.data || {};
    const items = (d.items || []).filter((it) => it && (it.title || url(it.image)));
    if (!items.length) return mode === 'edit' ? card(d.title || 'Портфолио', empty(mode, 'Добавьте работы: картинка, название, ссылка'), hl(b)) : '';
    return card(d.title || 'Портфолио', `<div class="cp-pf">${items.map((it) => {
      const u = url(it.url), img = url(it.image);
      const inner = `<div class="img">${img ? `<img src="${esc(img)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''}</div><div class="t"><b>${esc(it.title || '')}${u ? ico('arrow-up-right') : ''}</b>${it.text ? `<p>${esc(it.text)}</p>` : ''}</div>`;
      return u ? `<a class="cp-work" href="${esc(u)}" target="_blank" rel="noopener noreferrer nofollow">${inner}</a>` : `<div class="cp-work">${inner}</div>`;
    }).join('')}</div>`, hl(b));
  }

  function contacts(b, m, mode) {
    const d = b.data || {};
    const rows = [];
    if (d.email && /^[^\s@<>"']+@[^\s@<>"']+\.[a-z]{2,}$/i.test(d.email)) rows.push(['mail', 'Почта', d.email, `mailto:${d.email}`]);
    if (d.phone) { const tel = String(d.phone).replace(/[^\d+]/g, ''); rows.push(['phone', 'Телефон', d.phone, tel ? `tel:${tel}` : '']); }
    const site = url(d.site);
    if (site) rows.push(['globe', 'Сайт', site.replace(/^https:\/\/(www\.)?/, '').replace(/\/$/, ''), site]);
    if (d.address) rows.push(['map-pin', 'Адрес', d.address, '']);
    if (!rows.length) return mode === 'edit' ? card(d.title || 'Контакты', empty(mode, 'Укажите почту, телефон, сайт или адрес'), hl(b)) : '';
    return card(d.title || 'Контакты', `<div class="cp-contacts">${rows.map(([ic, label, val, href]) => {
      const inner = `<span class="ic">${ico(ic)}</span><div style="min-width:0"><span class="lbl">${label}</span><b>${esc(val)}</b></div>`;
      return href ? `<a class="cp-contact" href="${esc(href)}" ${href.startsWith('https:') ? 'target="_blank" rel="noopener noreferrer nofollow"' : ''}>${inner}</a>` : `<div class="cp-contact">${inner}</div>`;
    }).join('')}</div>`, hl(b));
  }

  function socials(b, m, mode) {
    const d = b.data || {};
    const items = (d.items || []).filter((it) => it && url(it.url));
    if (!items.length) return mode === 'edit' ? card(d.title || 'Мы в соцсетях', empty(mode, 'Добавьте ссылки на соцсети'), hl(b)) : '';
    return card(d.title || 'Мы в соцсетях', `<div class="cp-socials">${items.map((it) => { const s = SOCIAL[it.kind] || SOCIAL.website; return `<a class="cp-soc" href="${esc(url(it.url))}" target="_blank" rel="noopener noreferrer nofollow">${ico(s[0])}${s[1]}</a>`; }).join('')}</div>`, hl(b));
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
    hero, kpis, services, chart, heatmap, team, portfolio, contacts, socials, access, boardlink,
    about: (b, m, mode) => textBlock(b, m, mode, 'О компании'),
    text: (b, m, mode) => textBlock(b, m, mode, ''),
  };

  /** HTML одного блока (без обёртки ячейки) */
  function blockHtml(block, model, mode = 'public') {
    const fn = RENDER[block && block.type];
    return fn ? fn(block, model || {}, mode) : '';
  }
  const cellClass = (block) => (block.type === 'hero' || block.w !== 'half' ? 'cp-full' : '');

  /** Атрибуты корня: тема, акцент и оформление */
  function rootAttrs(model) {
    const ac = accentPair(model.accent);
    const st = styleOf(model);
    const theme = THEMES[model.theme] ? model.theme : 'modern';
    return `data-theme="${theme}" data-bg="${st.bg}" data-cards="${st.cards}" data-radius="${st.radius}" data-font="${st.font}" data-motion="${st.motion}" style="--ac:${esc(ac[0])};--ac2:${esc(ac[1])}"`;
  }
  const FX = '<div class="cp-fx" aria-hidden="true"><i></i><i></i><i></i></div>';

  /** Вся страница профиля */
  function render(model, opts = {}) {
    injectCss();
    const mode = opts.mode || 'public';
    const cells = (model.blocks || []).map((b) => {
      const h = blockHtml(b, model, mode);
      const anchor = ['contacts', 'portfolio'].includes(b.type) ? ` id="cp-${b.type}"` : '';
      return h ? `<div class="${cellClass(b)} cp-rv"${anchor}>${h}</div>` : '';
    }).join('');
    const foot = `<footer class="cp-foot cp-full"><span>Статистика обновляется автоматически · без деталей задач</span><span>Профиль создан в <a href="https://blocko.cloud" target="_blank" rel="noopener">Blocko</a></span></footer>`;
    return `<div class="cp" ${rootAttrs(model)}>${FX}<div class="cp-wrap"><div class="cp-grid">${cells}${foot}</div></div></div>`;
  }

  /** Анимации публичной страницы: появление блоков, счётчики, плавный переход к якорям */
  function animate(root) {
    const cp = root && root.querySelector('.cp');
    if (!cp) return;
    const reduce = window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches;
    const motion = cp.dataset.motion === 'on' && !reduce;
    cp.addEventListener('click', (e) => {
      const a = e.target.closest('[data-cp-scroll]');
      if (!a) return;
      const t = cp.querySelector(`#cp-${a.dataset.cpScroll}`);
      if (t) { e.preventDefault(); t.scrollIntoView({ behavior: motion ? 'smooth' : 'auto', block: 'start' }); }
    });
    const cells = [...cp.querySelectorAll('.cp-rv')];
    if (!motion || !('IntersectionObserver' in window)) { cells.forEach((c) => c.classList.add('in')); return; }
    const count = (el) => {
      const to = Number(el.dataset.count) || 0;
      const suf = el.dataset.suffix || '';
      if (to < 2) return;
      const t0 = performance.now(), dur = Math.min(1600, 600 + to * 4);
      const step = (t) => {
        const k = Math.min(1, (t - t0) / dur);
        const v = Math.round(to * (1 - Math.pow(1 - k, 3)));
        el.textContent = fmt(v) + suf;
        if (k < 1) requestAnimationFrame(step);
      };
      el.textContent = '0' + suf;
      requestAnimationFrame(step);
    };
    const io = new IntersectionObserver((list) => {
      list.forEach((en) => {
        if (!en.isIntersecting) return;
        const el = en.target;
        io.unobserve(el);
        const i = cells.indexOf(el);
        setTimeout(() => {
          el.classList.add('in');
          el.querySelectorAll('[data-count]').forEach(count);
        }, Math.min(240, (i % 2) * 90));
      });
    }, { threshold: 0.12, rootMargin: '0px 0px -40px 0px' });
    cells.forEach((c) => io.observe(c));
  }

  global.BlockoCompany = { ACCENTS, THEMES, STYLE_OPTS, DEFAULT_STYLE, KPI, SOCIAL, SERVICE_ICONS, render, blockHtml, cellClass, rootAttrs, accentPair, styleOf, animate, url, esc, injectCss, FX };
})(window);
