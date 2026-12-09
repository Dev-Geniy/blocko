// =====================================================================
// Blocko — сборка письма из блоков в HTML для почтовых программ.
// Письма живут по своим правилам: таблицы, стили прямо в тегах, ширина 600 px,
// без скриптов и внешних шрифтов — так письмо одинаково выглядит в Gmail, Outlook, Apple Mail.
//
// doc = { design: { accent, bg, card, text, font, radius, width }, footer: { company, address, note },
//         blocks: [{ id, type, data }], previewText }
// build(doc, { mode }) — mode: 'campaign' (рассылка: ссылка отписки и «открыть в браузере» обязательны),
//   'single' (одно письмо), 'preview-campaign' / 'preview-single' (предпросмотр в Blocko: вместо {имя} — пример).
// Личное поле {имя}: в рассылке → {{ contact.FIRSTNAME }}, в одном письме → {{ params.FIRSTNAME }}.
// Разметка в тексте: **жирный**, [текст ссылки](https://…), пустая строка — новый абзац.
// =====================================================================
(function (global) {
  'use strict';

  const BLOCKS = {
    header: { icon: 'panel-top', label: 'Шапка', hint: 'Логотип и название' },
    heading: { icon: 'heading', label: 'Заголовок', hint: 'Крупная строка' },
    text: { icon: 'align-left', label: 'Текст', hint: 'Абзацы, жирный, ссылки, {имя}' },
    button: { icon: 'mouse-pointer-click', label: 'Кнопка', hint: 'Ссылка-призыв' },
    image: { icon: 'image', label: 'Картинка', hint: 'Баннер или фото' },
    cards: { icon: 'layout-grid', label: 'Карточки', hint: 'Товары, услуги, новости — по 2 в ряд' },
    socials: { icon: 'share-2', label: 'Соцсети', hint: 'Ссылки на страницы' },
    divider: { icon: 'minus', label: 'Линия', hint: 'Разделитель' },
    spacer: { icon: 'move-vertical', label: 'Отступ', hint: 'Пустое место' },
  };
  const SOCIAL = { instagram: 'Instagram', telegram: 'Telegram', facebook: 'Facebook', tiktok: 'TikTok', youtube: 'YouTube', linkedin: 'LinkedIn', viber: 'Viber', whatsapp: 'WhatsApp', x: 'X', website: 'Сайт' };
  const FONTS = {
    sans: "-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif",
    serif: "Georgia,'Times New Roman',Times,serif",
  };
  const DEFAULT_DESIGN = { accent: '#2563eb', bg: '#f1f3f6', card: '#ffffff', text: '#1f2937', font: 'sans', radius: 14, width: 600 };

  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const HEX = /^#[0-9a-f]{6}$/i;
  const color = (v, d) => (HEX.test(String(v || '')) ? String(v) : d);
  function url(u, allowMail) {
    const s = String(u || '').trim();
    if (!s || s.length > 2000) return '';
    if (allowMail && /^mailto:[^\s<>"]+$/i.test(s)) return s;
    if (allowMail && /^tel:[+\d()\-\s]{3,30}$/i.test(s)) return s.replace(/\s+/g, '');
    try { const x = new URL(s); return x.protocol === 'https:' || x.protocol === 'http:' ? x.href : ''; } catch (e) { return ''; }
  }
  /** Контраст текста на цвете кнопки */
  function onColor(hex) {
    const n = parseInt(hex.slice(1), 16);
    const r = (n >> 16) & 255, g = (n >> 8) & 255, b = n & 255;
    return (0.299 * r + 0.587 * g + 0.114 * b) / 255 > 0.62 ? '#111827' : '#ffffff';
  }

  function token(mode, sample) {
    if (mode === 'campaign') return '{{ contact.FIRSTNAME }}';
    if (mode === 'single') return '{{ params.FIRSTNAME }}';
    return esc(sample || 'Анна');
  }
  /** Текст пользователя → безопасный HTML: экранирование, **жирный**, [ссылка](url), {имя} */
  function rich(text, ctx, linkColor) {
    let h = esc(text);
    h = h.replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>');
    h = h.replace(/\[([^\]]{1,200})\]\(([^)\s]{1,2000})\)/g, (m, label, href) => {
      const u = url(href.replace(/&amp;/g, '&'), true);
      return u ? `<a href="${esc(u)}" style="color:${linkColor};text-decoration:underline">${label}</a>` : label;
    });
    // Если имени у контакта нет — убираем и запятую перед ним: «Здравствуйте, {имя}!» → «Здравствуйте!»
    const v = ctx.mode === 'campaign' ? 'contact.FIRSTNAME' : ctx.mode === 'single' ? 'params.FIRSTNAME' : '';
    h = h.replace(/(,\s*)?\{\s*(имя|name)\s*\}/gi, (m, comma) => (v
      ? `{% if ${v} %}${comma || ''}{{ ${v} }}{% endif %}`
      : `${comma || ''}${token(ctx.mode, ctx.sample)}`));
    return h;
  }
  const paras = (text, ctx, style, linkColor) => String(text || '').split(/\n{2,}/).map((p) => p.trim()).filter(Boolean)
    .map((p) => `<p style="margin:0 0 14px;${style}">${rich(p, ctx, linkColor).replace(/\n/g, '<br>')}</p>`).join('');

  // ---------- блоки ----------
  const row = (inner, pad = '0 32px') => `<tr><td class="px" style="padding:${pad}">${inner}</td></tr>`;

  function block(b, ctx) {
    const d = b.data || {};
    const D = ctx.design;
    const align = d.align === 'center' ? 'center' : d.align === 'right' ? 'right' : 'left';
    switch (b.type) {
      case 'header': {
        const logo = url(d.logo);
        const a = d.align === 'left' ? 'left' : 'center';
        return row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="${a}" style="padding:28px 0 8px">
          ${logo ? `<img src="${esc(logo)}" alt="${esc(d.title || '')}" height="${Math.min(120, Math.max(24, Number(d.logoSize) || 48))}" style="display:block;${a === 'center' ? 'margin:0 auto 10px;' : 'margin:0 0 10px;'}border:0;outline:none;height:${Math.min(120, Math.max(24, Number(d.logoSize) || 48))}px;width:auto;border-radius:10px">` : ''}
          ${d.title ? `<div style="font-family:${ctx.font};font-size:15px;font-weight:700;letter-spacing:.02em;color:${D.text}">${esc(d.title)}</div>` : ''}
        </td></tr></table>`);
      }
      case 'heading': {
        const size = d.size === 'm' ? 22 : 30;
        return row(`<h1 style="margin:18px 0 10px;font-family:${ctx.font};font-size:${size}px;line-height:1.2;font-weight:800;letter-spacing:-.01em;color:${D.text};text-align:${align}">${rich(d.text || '', ctx, D.accent)}</h1>`);
      }
      case 'text':
        return row(`<div style="font-family:${ctx.font};font-size:16px;line-height:1.65;color:${D.text};text-align:${align};padding:6px 0 0">${paras(d.text, ctx, '', D.accent)}</div>`);
      case 'button': {
        const href = url(d.url, true);
        const bg = color(d.color, D.accent);
        const fg = onColor(bg);
        const a = d.align === 'left' ? 'left' : d.align === 'right' ? 'right' : 'center';
        const full = !!d.full;
        return row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr><td align="${a}" style="padding:14px 0 20px">
          <table role="presentation" cellpadding="0" cellspacing="0" ${full ? 'width="100%"' : ''}><tr><td align="center" bgcolor="${bg}" style="border-radius:${Math.min(28, D.radius)}px;background:${bg}">
            <a href="${esc(href || '#')}" target="_blank" style="display:${full ? 'block' : 'inline-block'};padding:14px 28px;font-family:${ctx.font};font-size:16px;font-weight:700;line-height:1;color:${fg};text-decoration:none;border-radius:${Math.min(28, D.radius)}px">${esc(d.text || 'Подробнее')}</a>
          </td></tr></table></td></tr></table>`);
      }
      case 'image': {
        const src = url(d.url);
        if (!src) return ctx.mode === 'preview' ? row(`<div style="margin:10px 0;padding:36px;border:2px dashed #cbd5e1;border-radius:${D.radius}px;text-align:center;font-family:${ctx.font};color:#94a3b8;font-size:13px">Картинка: добавьте ссылку или загрузите файл</div>`) : '';
        const href = url(d.link, true);
        const full = d.width !== 'auto';
        const img = `<img src="${esc(src)}" alt="${esc(d.alt || '')}" width="${full ? ctx.inner : ''}" style="display:block;${full ? `width:100%;max-width:${ctx.inner}px;` : 'max-width:100%;margin:0 auto;'}height:auto;border:0;outline:none;border-radius:${D.radius}px">`;
        return row(`<div style="padding:10px 0">${href ? `<a href="${esc(href)}" target="_blank">${img}</a>` : img}</div>`);
      }
      case 'cards': {
        const items = (d.items || []).filter((x) => x && (x.title || url(x.image))).slice(0, 8);
        if (!items.length) return ctx.mode === 'preview' ? row(`<div style="margin:10px 0;padding:24px;border:2px dashed #cbd5e1;border-radius:${D.radius}px;text-align:center;font-family:${ctx.font};color:#94a3b8;font-size:13px">Добавьте карточки: картинка, название, описание, ссылка</div>`) : '';
        const colW = Math.floor((ctx.inner - 16) / 2);
        const cell = (x) => {
          if (!x) return `<td class="col" width="${colW}" valign="top" style="width:${colW}px"></td>`;
          const img = url(x.image), href = url(x.url, true);
          return `<td class="col" width="${colW}" valign="top" style="width:${colW}px;padding:0 0 16px">
            <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="border:1px solid #e5e7eb;border-radius:${D.radius}px;border-collapse:separate;overflow:hidden">
              ${img ? `<tr><td style="padding:0"><img src="${esc(img)}" alt="" width="${colW}" style="display:block;width:100%;height:auto;border:0;border-radius:${D.radius}px ${D.radius}px 0 0"></td></tr>` : ''}
              <tr><td style="padding:14px 16px 16px;font-family:${ctx.font}">
                ${x.title ? `<div style="font-size:16px;font-weight:700;line-height:1.3;color:${D.text};margin:0 0 6px">${esc(x.title)}</div>` : ''}
                ${x.text ? `<div style="font-size:14px;line-height:1.5;color:#6b7280;margin:0 0 10px">${rich(x.text, ctx, D.accent)}</div>` : ''}
                ${x.price ? `<div style="font-size:15px;font-weight:800;color:${D.accent};margin:0 0 10px">${esc(x.price)}</div>` : ''}
                ${href ? `<a href="${esc(href)}" target="_blank" style="font-size:14px;font-weight:700;color:${D.accent};text-decoration:none">${esc(x.button || 'Подробнее')} →</a>` : ''}
              </td></tr></table></td>`;
        };
        let rows = '';
        for (let i = 0; i < items.length; i += 2) rows += `<tr>${cell(items[i])}<td class="gap" width="16" style="width:16px">&nbsp;</td>${cell(items[i + 1])}</tr>`;
        return row(`<table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="margin:10px 0 4px">${rows}</table>`);
      }
      case 'socials': {
        const items = (d.items || []).map((x) => ({ k: SOCIAL[x && x.kind] ? x.kind : 'website', u: url(x && x.url) })).filter((x) => x.u);
        if (!items.length) return '';
        return row(`<div style="text-align:center;padding:14px 0 6px;font-family:${ctx.font}">${items.map((x) => `<a href="${esc(x.u)}" target="_blank" style="display:inline-block;margin:4px;padding:8px 14px;border-radius:999px;border:1px solid #e5e7eb;font-size:13px;font-weight:600;color:${D.text};text-decoration:none">${SOCIAL[x.k]}</a>`).join('')}</div>`);
      }
      case 'divider':
        return row(`<div style="height:1px;line-height:1px;font-size:0;background:#e5e7eb;margin:18px 0">&nbsp;</div>`);
      case 'spacer':
        return row(`<div style="height:${d.size === 'l' ? 48 : d.size === 's' ? 12 : 28}px;line-height:1px;font-size:0">&nbsp;</div>`);
      default:
        return '';
    }
  }

  function footer(doc, ctx) {
    const f = doc.footer || {};
    const D = ctx.design;
    const lines = [];
    if (f.company) lines.push(`<strong style="color:#4b5563">${esc(f.company)}</strong>`);
    if (f.address) lines.push(esc(f.address));
    if (f.note) lines.push(rich(f.note, ctx, '#6b7280'));
    if (ctx.mode === 'campaign' || ctx.mode === 'preview-campaign') {
      const unsub = ctx.mode === 'campaign' ? '{{ unsubscribe }}' : '#';
      lines.push(`Вы получили это письмо, потому что подписаны на рассылку${f.company ? ` ${esc(f.company)}` : ''}. <a href="${unsub}" style="color:#6b7280;text-decoration:underline">Отписаться</a>`);
    }
    if (!lines.length) return '';
    return `<tr><td class="px" style="padding:22px 32px 30px;font-family:${ctx.font};font-size:12px;line-height:1.6;color:#9ca3af;text-align:center;border-top:1px solid #eef0f3">${lines.join('<br>')}</td></tr>`;
  }

  /** Готовое письмо */
  function build(doc, opts = {}) {
    const design = { ...DEFAULT_DESIGN, ...((doc && doc.design) || {}) };
    design.accent = color(design.accent, DEFAULT_DESIGN.accent);
    design.bg = color(design.bg, DEFAULT_DESIGN.bg);
    design.card = color(design.card, DEFAULT_DESIGN.card);
    design.text = color(design.text, DEFAULT_DESIGN.text);
    design.radius = Math.min(28, Math.max(0, Number(design.radius) || 0));
    const width = 600;
    const mode = opts.mode || 'preview';
    const ctx = { mode: mode.startsWith('preview') ? 'preview' : mode, sample: opts.sample, design, font: FONTS[design.font] || FONTS.sans, inner: width - 64 };
    const body = (doc.blocks || []).map((b) => block(b, ctx)).join('');
    const pre = String(doc.previewText || '').slice(0, 200);
    const mirror = mode === 'campaign' ? `<tr><td style="padding:10px 0;text-align:center;font-family:${ctx.font};font-size:11px;color:#9ca3af"><a href="{{ mirror }}" style="color:#9ca3af">Открыть письмо в браузере</a></td></tr>` : '';
    const footCtx = { ...ctx, mode }; // в подвале нужен исходный режим: ссылка отписки — в рассылке и её предпросмотре
    return `<!DOCTYPE html>
<html lang="ru" xmlns="http://www.w3.org/1999/xhtml"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light"><meta name="supported-color-schemes" content="light">
<title>${esc(opts.subject || '')}</title>
<style>
  body{margin:0;padding:0;background:${design.bg}}
  a{color:${design.accent}}
  img{-ms-interpolation-mode:bicubic}
  @media (max-width:620px){
    .wrap{width:100%!important}
    .px{padding-left:20px!important;padding-right:20px!important}
    .col{display:block!important;width:100%!important}
    .gap{display:none!important}
    h1{font-size:24px!important}
  }
</style></head>
<body style="margin:0;padding:0;background:${design.bg}">
${pre ? `<div style="display:none;max-height:0;overflow:hidden;opacity:0;color:transparent">${esc(pre)}${'&#847;&zwnj;&nbsp;'.repeat(40)}</div>` : ''}
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" bgcolor="${design.bg}" style="background:${design.bg}"><tr><td align="center" style="padding:24px 12px">
  <table role="presentation" class="wrap" width="${width}" cellpadding="0" cellspacing="0" style="width:${width}px;max-width:100%">
    ${mirror}
    <tr><td style="background:${design.card};border-radius:${design.radius + 4}px;overflow:hidden">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0">${body || row(`<div style="padding:40px 0;text-align:center;font-family:${ctx.font};color:#94a3b8">Добавьте блоки слева</div>`)}<tr><td style="height:18px;line-height:18px;font-size:0">&nbsp;</td></tr>${footer(doc, footCtx)}</table>
    </td></tr>
  </table>
</td></tr></table>
</body></html>`;
  }

  /** Шаблоны для старта */
  function template(kind, brand = {}) {
    const name = brand.company || 'Ваша компания';
    const common = { design: { ...DEFAULT_DESIGN, accent: brand.accent || DEFAULT_DESIGN.accent }, footer: { company: name, address: '', note: '' } };
    const id = () => Math.random().toString(36).slice(2, 9);
    const T = {
      news: [
        { type: 'header', data: { title: name, logo: brand.logo || '', align: 'center' } },
        { type: 'image', data: { url: brand.cover || '', width: 'full' } },
        { type: 'heading', data: { text: 'Главные новости месяца', size: 'l' } },
        { type: 'text', data: { text: 'Здравствуйте, {имя}!\n\nКоротко расскажите, что нового: запуск, результат, полезный совет. Одна мысль — один абзац.' } },
        { type: 'button', data: { text: 'Читать подробнее', url: brand.site || '', align: 'center' } },
        { type: 'divider', data: {} },
        { type: 'cards', data: { items: [{ title: 'Новинка', text: 'Пара строк о товаре или услуге', url: brand.site || '' }, { title: 'Совет', text: 'Чем полезно клиенту', url: brand.site || '' }] } },
      ],
      promo: [
        { type: 'header', data: { title: name, logo: brand.logo || '', align: 'center' } },
        { type: 'heading', data: { text: '−20% до пятницы', size: 'l', align: 'center' } },
        { type: 'text', data: { text: '{имя}, только для подписчиков: скидка на всё по промокоду **BLOCKO20**.', align: 'center' } },
        { type: 'button', data: { text: 'Выбрать со скидкой', url: brand.site || '', align: 'center' } },
        { type: 'cards', data: { items: [{ title: 'Товар 1', price: '999 ₴', url: brand.site || '' }, { title: 'Товар 2', price: '1 499 ₴', url: brand.site || '' }] } },
      ],
      letter: [
        { type: 'text', data: { text: 'Здравствуйте, {имя}!\n\nТекст письма.\n\nС уважением,\n' + name } },
      ],
    };
    return { ...common, blocks: (T[kind] || T.letter).map((b) => ({ id: id(), ...b })) };
  }

  global.BlockoMailHtml = { BLOCKS, SOCIAL, FONTS, DEFAULT_DESIGN, build, template, url, esc };
})(window);
