// =====================================================================
// Blocko Pro — чат проекта (board.html)
//
// • Мгновенная отправка: сообщение появляется сразу (локальная запись Firestore),
//   статус: ⏱ отправляется → ✓ доставлено → ✓✓ прочитано; при ошибке — «Повторить».
// • Ответы (цитаты), реакции эмодзи, редактирование и удаление своих сообщений, «В задачу»,
// • Скрепка — меню: фото (несколько), камера, файл, голосовое, диктовка; перетаскивание файлов в чат,
// • Голосовые сообщения: запись с живой волной, плеер из board-objects.js (BO.voice),
//   упоминания @имя, ссылки, большие эмодзи, группировка, разделители дней.
// • «Печатает…», кто в сети, счётчик непрочитанного (значок, заголовок вкладки),
//   всплывашки, звук и системные уведомления, когда вкладка свёрнута.
//
// Зависит от глобальных переменных и функций board.html:
//   db, firebase, currentUser, BOARD_ID, isLocalBoard, boardData, IMGBB_KEY,
//   MAX_CHAT_FILE_BYTES, MAX_STORED_FILE_BYTES, BlockoBilling, esc, safeUrl, jsArg, getAvatarHTML, showSystemToast,
//   openConfirmModal, SidebarManager, lucide.
// =====================================================================
(function () {
  'use strict';

  // ---------- настройки ----------
  const PAGE_SIZE = 50;
  const GROUP_WINDOW_MS = 5 * 60 * 1000;
  // Firestore на бесплатном тарифе: 20 000 записей в сутки. Поэтому «в сети» обновляем
  // раз в 2 минуты и только при открытой вкладке, а «печатает» — не чаще раза в 4 секунды.
  const HEARTBEAT_MS = 2 * 60 * 1000;
  const ONLINE_WINDOW_MS = 3.5 * 60 * 1000;
  const TYPING_WRITE_EVERY_MS = 4000;
  const TYPING_TTL_MS = 6500;
  const READ_WRITE_THROTTLE_MS = 10000;
  const MAX_TEXT = 5000;
  const REACTIONS = ['👍', '❤️', '😂', '🔥', '🎉', '😮', '😢', '✅'];
  const EMOJI_PANEL = ['😀', '😂', '😊', '😍', '🤔', '😎', '😅', '😢', '😡', '🙏', '👍', '👎', '👏', '🙌', '💪', '🤝', '👀', '🔥', '🎉', '✅', '❌', '⚡', '💡', '🚀', '📌', '📎', '⏰', '❤️', '💯', '⭐', '☕', '🍕'];
  const LEGACY_STICKERS = { 'thumbs-up': 'text-blue-500', heart: 'text-red-500', flame: 'text-amber-500', 'party-popper': 'text-blue-500', zap: 'text-amber-500', 'check-circle-2': 'text-green-500' };
  const LS = {
    read: () => `blocko_chat_read_${BOARD_ID}`,
    sound: 'blocko_chat_sound',
    notify: 'blocko_chat_notify',
        banner: 'blocko_chat_notify_banner_closed',
    cleared: () => `blocko_chat_cleared_${BOARD_ID}`,
  };
  const lsGet = (k, d = null) => { try { const v = localStorage.getItem(k); return v === null ? d : v; } catch (e) { return d; } };
  const lsSet = (k, v) => { try { localStorage.setItem(k, v); } catch (e) { /* приватный режим */ } };

  // ---------- состояние ----------
  const S = {
    started: false,
    chatCol: null,
    presenceCol: null,
    unsubMessages: null,
    unsubPresence: null,
    limit: PAGE_SIZE,
    messages: [],          // [{ id, data, ts, pending }]
    byId: new Map(),
    seen: new Set(),
    failed: new Map(),     // id → payload (не ушло на сервер)
    uploads: new Map(),    // id → { kind, name, preview }
    presence: new Map(),   // uid → { lastActive, typingUntil, lastReadAt }
    rendered: new Map(),   // key → html
    firstLoad: true,
    hasMore: false,
    lastReadTs: 0,
    notifyFloor: Date.now() - 15000,
    replyTo: null,
    editingId: null,
    activeRowId: null,
    pickerFor: null,
    lastTypingWrite: 0,
    lastHeartbeat: 0,
    lastReadWrite: 0,
    readWriteTimer: null,
    presenceDisabled: false,
    typingTimer: null,
    mention: { open: false, items: [], index: 0, start: 0 },
    openChatOnLoad: new URLSearchParams(location.search).get('chat') === '1',
        baseTitle: '',
    clearedAt: 0,         // «Очистить у себя»: сообщения до этого времени скрыты только у меня
    cleaning: false,
  };

  const $ = (id) => document.getElementById(id);
  const me = () => (typeof currentUser !== 'undefined' && currentUser ? currentUser : null);
  const myId = () => (me() ? me().id : null);
  const FV = () => firebase.firestore.FieldValue;

  function isChatOpen() {
    const el = $('chatSidebar');
    return !!el && !el.classList.contains('translate-x-full') && el.style.display !== 'none';
  }
  const pageVisible = () => document.visibilityState === 'visible';

  // ---------- стили ----------
  function injectStyles() {
    if ($('blockoChatStyles')) return;
    const css = `
      #chatMessages{scroll-behavior:auto;overscroll-behavior:contain}
      .chat-row{display:flex;gap:8px;align-items:flex-end;position:relative;margin-top:10px}
      .chat-row.grouped{margin-top:2px}
      .chat-row.me{flex-direction:row-reverse}
      .chat-av{width:32px;flex:0 0 32px}
      .chat-col{display:flex;flex-direction:column;min-width:0;max-width:82%}
      .chat-row.me .chat-col{align-items:flex-end}
      .chat-name{font-size:11px;font-weight:600;color:#71717a;margin:0 0 3px 10px;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
      .chat-bubble{position:relative;padding:7px 11px 6px;border-radius:16px;font-size:14px;line-height:1.4;word-break:break-word;overflow-wrap:anywhere;white-space:pre-wrap;max-width:100%}
      .chat-row:not(.me) .chat-bubble{background:#f4f4f5;color:#18181b;border-bottom-left-radius:6px}
      .chat-row.me .chat-bubble{background:#2563eb;color:#fff;border-bottom-right-radius:6px}
      .dark .chat-row:not(.me) .chat-bubble{background:#27272a;color:#f4f4f5}
      .chat-row.grouped:not(.me) .chat-bubble{border-top-left-radius:6px}
      .chat-row.grouped.me .chat-bubble{border-top-right-radius:6px}
      .chat-bubble.bare{background:transparent!important;padding:0;color:inherit!important}
      .chat-bubble.big-emoji{font-size:40px;line-height:1.15;padding:0;background:transparent!important}
      .chat-bubble a{text-decoration:underline;text-underline-offset:2px}
      .chat-row:not(.me) .chat-bubble a{color:#2563eb}.dark .chat-row:not(.me) .chat-bubble a{color:#60a5fa}
      .chat-mention{font-weight:600;border-radius:4px;padding:0 2px}
      .chat-row:not(.me) .chat-mention{color:#2563eb;background:rgba(37,99,235,.08)}
      .dark .chat-row:not(.me) .chat-mention{color:#93c5fd;background:rgba(96,165,250,.12)}
      .chat-row.me .chat-mention{background:rgba(255,255,255,.18)}
      .chat-mention.mine{background:rgba(245,158,11,.22)!important;color:inherit!important}
      .chat-meta{float:right;display:inline-flex;align-items:center;gap:3px;font-size:10.5px;line-height:1;margin:8px -2px -2px 10px;white-space:nowrap;user-select:none}
      .chat-row:not(.me) .chat-meta{color:#a1a1aa}
      .chat-row.me .chat-meta{color:rgba(255,255,255,.72)}
      .chat-bubble.bare .chat-meta,.chat-bubble.big-emoji .chat-meta{float:none;margin:4px 0 0;color:#a1a1aa;font-size:10.5px}
      .chat-meta svg{width:14px;height:14px}
      .chat-meta .read{color:#bfdbfe}.chat-bubble.bare .chat-meta .read{color:#3b82f6}
      .chat-quote{display:block;border-left:3px solid currentColor;padding:2px 8px;margin:1px 0 5px;border-radius:4px;font-size:12.5px;cursor:pointer;opacity:.9;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:260px}
      .chat-row:not(.me) .chat-quote{color:#2563eb;background:rgba(37,99,235,.06)}
      .dark .chat-row:not(.me) .chat-quote{color:#93c5fd;background:rgba(96,165,250,.08)}
      .chat-row.me .chat-quote{background:rgba(255,255,255,.14)}
      .chat-quote b{display:block;font-weight:600;font-size:12px}
      .chat-quote span{color:inherit;opacity:.85}
      .chat-reacts{display:flex;flex-wrap:wrap;gap:4px;margin-top:4px}
      .chat-react{display:inline-flex;align-items:center;gap:3px;height:24px;padding:0 8px;border-radius:999px;font-size:13px;border:1px solid #e4e4e7;background:#fff;color:#3f3f46;cursor:pointer;transition:background .15s}
      .dark .chat-react{background:#18181b;border-color:#3f3f46;color:#d4d4d8}
      .chat-react.on{border-color:#3b82f6;background:#eff6ff;color:#1d4ed8}
      .dark .chat-react.on{background:rgba(59,130,246,.15);color:#93c5fd}
      .chat-react small{font-size:11.5px;font-weight:600}
      .chat-actions{position:absolute;top:-14px;display:none;gap:2px;padding:2px;border-radius:10px;background:#fff;border:1px solid #e4e4e7;box-shadow:0 4px 12px -2px rgb(0 0 0 / .1);z-index:5}
      .dark .chat-actions{background:#27272a;border-color:#3f3f46}
      .chat-row:not(.me) .chat-actions{right:-6px}.chat-row.me .chat-actions{left:-6px}
      .chat-row.me .chat-col{position:relative}.chat-row:not(.me) .chat-col{position:relative}
      @media (hover:hover){.chat-row:hover .chat-actions{display:flex}}
      .chat-row.is-active .chat-actions{display:flex}
      .chat-actions button{width:28px;height:28px;display:flex;align-items:center;justify-content:center;border-radius:8px;color:#71717a}
      .chat-actions button:hover{background:#f4f4f5;color:#18181b}.dark .chat-actions button:hover{background:#3f3f46;color:#fff}
      .chat-actions svg{width:15px;height:15px}
      .chat-picker{position:absolute;top:-52px;display:flex;gap:2px;padding:4px;border-radius:999px;background:#fff;border:1px solid #e4e4e7;box-shadow:0 8px 24px -6px rgb(0 0 0 / .15);z-index:6}
      .dark .chat-picker{background:#27272a;border-color:#3f3f46}
      .chat-row:not(.me) .chat-picker{left:0}.chat-row.me .chat-picker{right:0}
      .chat-picker button{width:34px;height:34px;font-size:20px;border-radius:999px;transition:transform .1s}
      .chat-picker button:hover{transform:scale(1.18);background:#f4f4f5}.dark .chat-picker button:hover{background:#3f3f46}
      .chat-day{display:flex;justify-content:center;margin:16px 0 4px}
      .chat-day span{font-size:11px;font-weight:600;color:#71717a;background:#f4f4f5;padding:3px 10px;border-radius:999px}
      .dark .chat-day span{background:#27272a;color:#a1a1aa}
      .chat-unread{display:flex;align-items:center;gap:8px;margin:14px 0 2px;color:#2563eb;font-size:11px;font-weight:600}
      .chat-unread:before,.chat-unread:after{content:"";flex:1;height:1px;background:currentColor;opacity:.3}
      .dark .chat-unread{color:#60a5fa}
      .chat-row.flash .chat-bubble{animation:chatFlash 1.4s ease}
      @keyframes chatFlash{0%,40%{box-shadow:0 0 0 3px rgba(59,130,246,.45)}100%{box-shadow:0 0 0 0 rgba(59,130,246,0)}}
      .chat-row.failed .chat-bubble{opacity:.75}
      .chat-fail{display:flex;gap:10px;font-size:11.5px;color:#dc2626;margin-top:3px}
      .chat-fail button{font-weight:600;text-decoration:underline}
      .chat-typing-dots{display:inline-flex;gap:3px;margin-right:6px;vertical-align:middle}
      .chat-typing-dots i{width:5px;height:5px;border-radius:50%;background:currentColor;animation:chatDot 1.2s infinite ease-in-out}
      .chat-typing-dots i:nth-child(2){animation-delay:.15s}.chat-typing-dots i:nth-child(3){animation-delay:.3s}
      @keyframes chatDot{0%,80%,100%{opacity:.25;transform:translateY(0)}40%{opacity:1;transform:translateY(-2px)}}
      .chat-img{display:block;max-width:240px;max-height:320px;width:auto;border-radius:12px;cursor:zoom-in;margin:2px 0 4px;background:#e4e4e7}
      .chat-upload{position:relative;display:inline-block}
      .chat-upload:after{content:"";position:absolute;inset:0;border-radius:12px;background:rgba(0,0,0,.25)}
      .chat-spin{width:16px;height:16px;border-radius:50%;border:2px solid currentColor;border-right-color:transparent;animation:chatSpin .8s linear infinite;display:inline-block;vertical-align:middle}
      @keyframes chatSpin{to{transform:rotate(360deg)}}
      #chatInput{resize:none;max-height:140px}
      #chatInput:focus,#chatInput:focus-visible{outline:none!important;box-shadow:none!important}
            .chat-react{animation:chatPop .25s ease}
      @keyframes chatPop{0%{transform:scale(.6)}70%{transform:scale(1.12)}100%{transform:scale(1)}}
      .chat-picker{animation:chatRise .16s ease-out}
      @keyframes chatRise{from{opacity:0;transform:translateY(6px) scale(.96)}to{opacity:1;transform:none}}
      .chat-attach{position:absolute;left:10px;bottom:calc(100% - 4px);z-index:25;width:236px;padding:6px;border-radius:18px;background:#fff;border:1px solid #e4e4e7;box-shadow:0 18px 40px -12px rgb(0 0 0 / .28);transform-origin:bottom left;animation:chatRise .18s cubic-bezier(.2,.8,.2,1)}
      .dark .chat-attach{background:#18181b;border-color:#3f3f46}
      .chat-attach button{width:100%;display:flex;align-items:center;gap:12px;padding:8px 10px;border-radius:12px;text-align:left;color:#18181b}
      .dark .chat-attach button{color:#f4f4f5}
      .chat-attach button:hover,.chat-attach button:focus-visible{background:#f4f4f5;outline:none}.dark .chat-attach button:hover,.dark .chat-attach button:focus-visible{background:#27272a}
            .chat-attach i,.chat-attach svg{flex:none}
      .chat-menu{left:auto;right:10px;top:calc(100% - 4px);bottom:auto;width:260px;transform-origin:top right}
      .chat-attach button.is-danger b{color:#dc2626}.dark .chat-attach button.is-danger b{color:#f87171}
      .chat-attach .ic{width:34px;height:34px;border-radius:11px;display:flex;align-items:center;justify-content:center;color:#fff;flex:none}
      .chat-attach .ic svg{width:17px;height:17px}
      .chat-attach b{display:block;font-size:13.5px;font-weight:600;line-height:1.2}
      .chat-attach small{display:block;font-size:11.5px;color:#71717a;line-height:1.25;margin-top:1px}
      .chat-rec{display:flex;align-items:center;gap:8px;height:44px;padding:0 4px 0 2px}
      .chat-rec.hidden{display:none}
      .chat-rec__x{width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;color:#71717a;flex:none}
      .chat-rec__x:hover{color:#ef4444;background:#fef2f2}.dark .chat-rec__x:hover{background:rgba(239,68,68,.12)}
      .chat-rec__dot{width:9px;height:9px;border-radius:99px;background:#ef4444;flex:none;animation:chatBlink 1s infinite}
      @keyframes chatBlink{50%{opacity:.25}}
      .chat-rec__time{font-size:14px;font-weight:600;font-variant-numeric:tabular-nums;color:#18181b;flex:none;min-width:38px}.dark .chat-rec__time{color:#fff}
      .chat-rec__wave{flex:1;min-width:0;height:30px;color:#ef4444}
      .chat-rec__send{width:40px;height:40px;border-radius:12px;display:flex;align-items:center;justify-content:center;background:#2563eb;color:#fff;flex:none}
      .chat-rec__send:active{transform:scale(.95)}
      .chat-bubble .bo-voice{--vk:#2563eb;min-width:220px;max-width:280px;margin:1px 0 3px;background:rgba(37,99,235,.08)}
      .dark .chat-row:not(.me) .chat-bubble .bo-voice{--vk:#60a5fa;background:rgba(96,165,250,.1)}
      .chat-row.me .chat-bubble .bo-voice{--vk:#fff;background:rgba(255,255,255,.14)}
      .chat-row.me .chat-bubble .bo-voice__btn{color:#2563eb;box-shadow:none}
      .chat-row.me .chat-bubble .bo-voice__wave i{background:rgba(255,255,255,.4)}.chat-row.me .chat-bubble .bo-voice__wave i.on{background:#fff}
      .chat-row.me .chat-bubble .bo-voice__time{color:rgba(255,255,255,.85)}
            .chat-bubble .bo-voice{white-space:normal}
      .chat-bubble.is-voice{padding:5px 8px 5px 5px}.chat-bubble.is-voice .bo-voice{background:transparent;padding:2px 4px 2px 2px;margin:0}
            .chat-bubble.is-voice .chat-meta{float:none;display:flex;justify-content:flex-end;margin:-2px 6px 1px 0}
      @media (hover:none){.chat-row.is-active .chat-actions{order:5;position:static;display:flex;margin-top:6px;align-self:flex-start;box-shadow:0 6px 18px -6px rgb(0 0 0 / .25)}.chat-row.me.is-active .chat-actions{align-self:flex-end}.chat-actions button{width:auto;min-width:54px;height:50px;padding:0 6px;flex-direction:column;gap:3px}.chat-actions svg{width:18px;height:18px}.chat-al{display:block!important;font-size:10.5px;font-weight:500;line-height:1}}
      .chat-al{display:none}
      @media (hover:none){.chat-actions [data-act=picker]{display:none}}
      .chat-drop{position:absolute;inset:8px;z-index:30;display:none;align-items:center;justify-content:center;flex-direction:column;gap:8px;border:2px dashed #3b82f6;border-radius:18px;background:rgba(239,246,255,.92);color:#1d4ed8;font-size:14px;font-weight:600;pointer-events:none}
      .dark .chat-drop{background:rgba(23,37,84,.9);color:#93c5fd}
      .chat-drop.on{display:flex}
      @media (prefers-reduced-motion:reduce){.chat-typing-dots i,.chat-row.flash .chat-bubble,.chat-spin,.chat-react,.chat-picker,.chat-attach,.chat-rec__dot{animation:none}}
    `;
    const style = document.createElement('style');
    style.id = 'blockoChatStyles';
    style.textContent = css;
    document.head.appendChild(style);
  }

  // ---------- утилиты ----------
  function tsOf(data) {
    const t = data && data.timestamp;
    if (!t) return 0;
    if (typeof t.toMillis === 'function') return t.toMillis();
    if (typeof t === 'number') return t;
    if (t.seconds) return t.seconds * 1000;
    const p = Date.parse(t);
    return Number.isNaN(p) ? 0 : p;
  }
  const timeLabel = (ts) => (ts ? new Date(ts).toLocaleTimeString('ru-RU', { hour: '2-digit', minute: '2-digit' }) : '');
  const dayKey = (ts) => { const d = new Date(ts); return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`; };
  function dayLabel(ts) {
    const d = new Date(ts);
    const today = new Date();
    const y = new Date(); y.setDate(today.getDate() - 1);
    if (dayKey(ts) === dayKey(today.getTime())) return 'Сегодня';
    if (dayKey(ts) === dayKey(y.getTime())) return 'Вчера';
    return d.toLocaleDateString('ru-RU', { day: 'numeric', month: 'long', year: d.getFullYear() === today.getFullYear() ? undefined : 'numeric' });
  }
  const members = () => (boardData && boardData.users) || {};
  function userView(u) {
    u = u || {};
    const fresh = u.id && members()[u.id];
    return fresh ? { ...u, ...fresh, id: u.id } : u;
  }
  const shortName = (name) => String(name || 'Участник').trim().split(/\s+/)[0];
  function previewText(data) {
    if (!data) return '';
    if (data.text) return String(data.text).replace(/\s+/g, ' ').slice(0, 140);
    if (data.sticker) return 'Стикер';
    if (data.attachment) return data.attachment.type === 'image' ? '🖼 Фото' : data.attachment.type === 'voice' ? `🎤 Голосовое${data.attachment.duration ? ` · ${fmtDur(data.attachment.duration)}` : ''}` : `📎 ${data.attachment.name || 'Файл'}`;
    return 'Сообщение';
  }
    const fmtDur = (sec) => { sec = Math.max(0, Math.round(Number(sec) || 0)); return `${Math.floor(sec / 60)}:${String(sec % 60).padStart(2, '0')}`; };
  const PICTO = /\p{Extended_Pictographic}/gu;
  function isBigEmoji(text) {
    const t = String(text || '').trim();
    if (!t || t.length > 24) return false;
    if (!/^[\p{Extended_Pictographic}\p{Emoji_Component}‍️\s]+$/u.test(t)) return false;
    const n = (t.match(PICTO) || []).length;
    return n >= 1 && n <= 3;
  }

  // Текст сообщения → безопасный HTML: ссылки, упоминания, переносы строк
  function renderText(raw) {
    const text = String(raw || '');
    const parts = text.split(/(https?:\/\/[^\s<>"'`]+)/g);
    const names = Object.entries(members())
      .map(([uid, u]) => ({ uid, name: String((u && u.name) || '').trim() }))
      .filter((m) => m.name.length >= 2)
      .sort((a, b) => b.name.length - a.name.length);
    const mine = myId();
    let html = '';
    parts.forEach((part, i) => {
      if (i % 2 === 1) {
        let url = part;
        let tail = '';
        const m = url.match(/[.,!?;:)\]]+$/);
        if (m) { tail = m[0]; url = url.slice(0, -tail.length); }
        const safe = safeUrl(url);
        html += safe ? `<a href="${esc(safe)}" target="_blank" rel="noopener noreferrer">${esc(url)}</a>${esc(tail)}` : esc(part);
        return;
      }
      let chunk = esc(part);
      names.forEach(({ uid, name }) => {
        const token = `@${esc(name)}`;
        if (chunk.includes(token)) {
          chunk = chunk.split(token).join(`<span class="chat-mention${uid === mine ? ' mine' : ''}">${token}</span>`);
        }
      });
      html += chunk;
    });
    return html;
  }

  function extractMentions(text) {
    const out = [];
    Object.entries(members()).forEach(([uid, u]) => {
      const name = String((u && u.name) || '').trim();
      if (name.length >= 2 && uid !== myId() && text.includes(`@${name}`)) out.push(uid);
    });
    return out.slice(0, 20);
  }

  function reactionsOf(data) {
    // reactions: { uid: '👍' } + старые лайки (likes: [uid]) показываем как ❤️
    const map = {};
    const r = (data && data.reactions) || {};
    Object.entries(r).forEach(([uid, emoji]) => { if (typeof emoji === 'string' && emoji) (map[emoji] = map[emoji] || new Set()).add(uid); });
    ((data && data.likes) || []).forEach((uid) => {
      if (!r[uid]) (map['❤️'] = map['❤️'] || new Set()).add(uid);
    });
    return map;
  }
  function myReaction(data) {
    const uid = myId();
    const r = (data && data.reactions) || {};
    if (r[uid]) return r[uid];
    if (((data && data.likes) || []).includes(uid)) return '❤️';
    return null;
  }

  function othersReadMax() {
    let max = 0;
    S.presence.forEach((p, uid) => { if (uid !== myId() && typeof p.lastReadAt === 'number' && p.lastReadAt > max) max = p.lastReadAt; });
    return max;
  }

    const icon = (name, cls = '') => `<i data-lucide="${name}" class="${cls}"></i>`;
  // Сделать задачу из сообщения может тот, кто меняет доску
  function canTask() {
    const u = members()[myId()];
    return typeof quickAddCard === 'function' && !(u && u.role === 'viewer');
  }

  // ---------- рендер одного сообщения ----------
  function messageHtml(m, opts) {
    const d = m.data || {};
    const user = userView(d.user);
    const isMe = user.id === myId();
    const big = !d.attachment && !d.sticker && !d.replyTo && isBigEmoji(d.text);
    const isOwner = boardData && boardData.owner === myId();

    // статус своего сообщения
    let status = '';
    if (isMe) {
      if (m.failed) status = icon('alert-circle');
      else if (m.pending || m.uploading) status = icon('clock');
      else if (m.ts && m.ts <= opts.readMax) status = `<span class="read">${icon('check-check')}</span>`;
      else status = icon('check');
    }
    const meta = `<span class="chat-meta" title="${esc(m.ts ? new Date(m.ts).toLocaleString('ru-RU') : '')}">${d.editedAt ? 'изм. ' : ''}${esc(timeLabel(m.ts || Date.now()))}${status}</span>`;

    let quote = '';
    if (d.replyTo && typeof d.replyTo === 'object') {
      quote = `<span class="chat-quote" data-act="jump" data-target="${esc(String(d.replyTo.id || ''))}"><b>${esc(d.replyTo.name || 'Сообщение')}</b><span>${esc(String(d.replyTo.text || '').slice(0, 140))}</span></span>`;
    }

    let body = '';
    let bubbleCls = 'chat-bubble';
    if (d.call && typeof d.call === 'object' && d.text) {
      bubbleCls += ' is-call';
      body = callHtml(d);
    } else if (d.sticker && LEGACY_STICKERS[d.sticker]) {
      bubbleCls += ' bare';
      body = `<div class="p-2">${icon(d.sticker, `w-12 h-12 ${LEGACY_STICKERS[d.sticker]}`)}</div>`;
    } else if (d.attachment && d.attachment.type === 'image') {
      const url = m.preview || safeUrl(d.attachment.url);
      body = url ? `<span class="${m.uploading ? 'chat-upload' : ''}"><img class="chat-img" src="${esc(url)}" alt="${esc(d.attachment.name || 'Фото')}" loading="lazy" ${m.uploading ? '' : 'data-act="image"'}></span>` : '';
      if (!d.text) bubbleCls += ' bare';
            } else if (d.attachment && d.attachment.type === 'voice') {
      const a = d.attachment;
      bubbleCls += ' is-voice';
      body = m.uploading
        ? `<span class="inline-flex items-center gap-2 py-1"><span class="chat-spin"></span>Голосовое ${esc(fmtDur(a.duration))}…</span>`
        : (window.BO ? BO.voice({ id: `chat_${m.id}`, duration: a.duration, wave: a.wave, audioUrl: a.url && !String(a.url).startsWith('data:') ? a.url : '', audioData: String(a.url || '').startsWith('data:audio') ? a.url : '' }) : '');
    } else if (d.attachment) {
      body = fileHtml(m, d, isMe);
    }
    if (d.text && !(d.call && typeof d.call === 'object')) body += big ? esc(String(d.text).trim()) : renderText(d.text);
    if (big) bubbleCls = 'chat-bubble big-emoji';

    const reacts = reactionsOf(d);
    const mine = myReaction(d);
    const reactHtml = Object.keys(reacts).length
      ? `<div class="chat-reacts">${Object.entries(reacts).map(([emoji, set]) => {
          const names = [...set].map((uid) => shortName((members()[uid] || {}).name)).join(', ');
          return `<button class="chat-react${emoji === mine ? ' on' : ''}" data-act="react" data-emoji="${esc(emoji)}" title="${esc(names)}">${esc(emoji)}<small>${set.size}</small></button>`;
        }).join('')}</div>`
      : '';

    const canAct = !m.pending && !m.failed && !m.uploading;
    const actions = canAct ? `<div class="chat-actions" role="toolbar">
        <button data-act="picker" title="Реакция" aria-label="Реакция">${icon('smile-plus')}<span class="chat-al">Реакция</span></button>
        <button data-act="reply" title="Ответить" aria-label="Ответить">${icon('reply')}<span class="chat-al">Ответить</span></button>
                ${d.text ? `<button data-act="copy" title="Копировать" aria-label="Копировать">${icon('copy')}<span class="chat-al">Копия</span></button>` : ''}
        ${d.text && canTask() ? `<button data-act="task" title="Сделать задачей" aria-label="Сделать задачей">${icon('square-plus')}<span class="chat-al">В задачу</span></button>` : ''}
        ${isMe && d.text && !d.sticker ? `<button data-act="edit" title="Изменить" aria-label="Изменить">${icon('pencil')}<span class="chat-al">Изменить</span></button>` : ''}
        ${isMe || isOwner ? `<button data-act="delete" title="Удалить" aria-label="Удалить">${icon('trash-2')}<span class="chat-al">Удалить</span></button>` : ''}
      </div>` : '';
    const picker = S.pickerFor === m.id ? `<div class="chat-picker">${REACTIONS.map((e) => `<button data-act="react" data-emoji="${e}" class="${e === mine ? 'bg-blue-50 dark:bg-blue-900/30' : ''}">${e}</button>`).join('')}</div>` : '';

    const fail = m.failed ? `<div class="chat-fail">Не отправлено <button data-act="retry">Повторить</button><button data-act="discard">Удалить</button></div>` : '';
    const avatar = isMe ? '' : `<div class="chat-av">${opts.grouped ? '' : getAvatarHTML(user, 'w-8 h-8')}</div>`;
    const name = !isMe && !opts.grouped ? `<div class="chat-name">${esc(user.name || 'Участник')}</div>` : '';

    return `<div class="chat-row${isMe ? ' me' : ''}${opts.grouped ? ' grouped' : ''}${m.failed ? ' failed' : ''}${S.activeRowId === m.id ? ' is-active' : ''}" id="msg_${esc(m.id)}" data-id="${esc(m.id)}">
      ${avatar}
      <div class="chat-col">
        ${name}${picker}${actions}
        <div class="${bubbleCls}">${quote}${body}${meta}</div>
        ${reactHtml}${fail}
      </div>
    </div>`;
  }

  // Итог созвона (video-call.js): «Созвон · 24 мин», кто был, по какой задаче
  function callHtml(d) {
    const lines = String(d.text || '').split('\n');
    const head = lines[0].split(' · ');
    const title = head.slice(0, 2).join(' · ');
    const who = head.slice(2).join(' · ');
    const card = lines.slice(1).join(' ');
    return `<div class="flex items-start gap-2.5 py-0.5">
      <span class="w-8 h-8 rounded-full bg-emerald-100 dark:bg-emerald-900/40 text-emerald-600 dark:text-emerald-300 inline-flex items-center justify-center shrink-0">${icon('video', 'w-4 h-4')}</span>
      <span class="min-w-0 flex flex-col">
        <b class="font-semibold">${esc(title)}</b>
        ${who ? `<span class="text-xs opacity-80">${esc(who)}</span>` : ''}
        ${card ? `<span class="text-xs opacity-80">${esc(card)}</span>` : ''}
      </span>
    </div>`;
  }

  function fileHtml(m, d, isMe) {
    const a = d.attachment;
    if (a.expired || (a.expiresAt && Date.now() > a.expiresAt)) {
      if (a.url && !m.pending) queueExpiredPurge(m.id);
      return `<span class="text-xs italic opacity-80">⏳ Срок хранения файла истёк, файл удалён</span>`;
    }
    const isBurn = a.retention === 'burn';
    const fileUrl = safeUrl(a.url, { allowData: true });
    const fileName = String(a.name || 'file');
    const sub = isMe ? 'text-white/70' : 'text-gray-500';
    const btn = m.uploading
      ? '<span class="chat-spin"></span>'
      : isBurn
        ? `<button data-act="burn" class="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10" title="Скачать и уничтожить">${icon('download', 'w-4 h-4')}</button>`
        : (fileUrl ? `<a href="${esc(fileUrl)}" download="${esc(fileName)}" class="p-1.5 rounded-lg hover:bg-black/10 dark:hover:bg-white/10 !no-underline" title="Скачать">${icon('download', 'w-4 h-4')}</a>` : '');
    return `<span class="flex items-center gap-2.5 min-w-[180px] max-w-[260px] py-0.5" style="white-space:normal">
        <span class="w-9 h-9 rounded-lg flex items-center justify-center flex-shrink-0 ${isMe ? 'bg-white/15' : 'bg-white dark:bg-gray-700'}">${icon(isBurn ? 'flame' : 'file-text', 'w-4 h-4')}</span>
        <span class="flex-1 min-w-0 flex flex-col">
          <span class="text-[13px] font-semibold truncate" title="${esc(fileName)}">${esc(fileName)}</span>
          <span class="text-[11px] ${sub}">${esc(a.size || '')}${isBurn ? ' · одно скачивание' : a.retention === '1day' ? ' · хранится 1 день' : a.retention === '7days' ? ' · хранится 7 дней' : ''}</span>
        </span>
        ${btn}
      </span>`;
  }

  // ---------- рендер ленты (по ключам: меняем только изменившиеся узлы) ----------
  function buildItems() {
        const list = S.messages.filter((m) => !hiddenForMe(m));
    S.failed.forEach((payload, id) => { if (!S.byId.has(id)) list.push({ id, data: payload, ts: payload.clientTs || Date.now(), failed: true }); });
    S.uploads.forEach((u, id) => list.push({ id, data: { user: me(), text: '', attachment: { type: u.kind, name: u.name, size: u.size, duration: u.duration } }, ts: u.ts, uploading: true, preview: u.preview }));
    list.sort((a, b) => (a.ts || Infinity) - (b.ts || Infinity));

    const items = [];
    const readMax = othersReadMax();
    let prev = null;
    let unreadPlaced = false;
    const unreadFrom = S.unreadAnchor || 0;
    list.forEach((m) => {
      const ts = m.ts || Date.now();
      if (!prev || dayKey(prev.ts || Date.now()) !== dayKey(ts)) items.push({ key: `day_${dayKey(ts)}`, html: `<div class="chat-day"><span>${esc(dayLabel(ts))}</span></div>` });
      const uid = m.data && m.data.user && m.data.user.id;
      if (!unreadPlaced && unreadFrom && uid !== myId() && ts > unreadFrom && !m.pending) {
        items.push({ key: 'unread_divider', html: '<div class="chat-unread">Новые сообщения</div>' });
        unreadPlaced = true;
      }
      const grouped = !!prev && prev.data && prev.data.user && uid === prev.data.user.id
        && dayKey(prev.ts || Date.now()) === dayKey(ts) && ts - (prev.ts || ts) < GROUP_WINDOW_MS && !prev.failed;
      items.push({ key: `m_${m.id}`, html: messageHtml(m, { grouped, readMax }) });
      prev = m;
    });
    return items;
  }

  function render(opts = {}) {
    const box = $('chatMessages');
    if (!box || (typeof isLocalBoard !== 'undefined' && isLocalBoard)) return;
    const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 140;
    const fromBottom = box.scrollHeight - box.scrollTop;

    const items = buildItems();
    // шапка: «показать ранее» / пустой чат
    const head = [];
    if (S.hasMore) head.push({ key: 'more', html: `<div class="flex justify-center py-2"><button data-act="more" class="text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline">Показать предыдущие сообщения</button></div>` });
    if (!items.length) {
      head.push({ key: 'empty', html: `<div class="flex-1 flex flex-col items-center justify-center text-center py-12 px-6 text-gray-400">
        <div class="w-12 h-12 rounded-2xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center mb-3">${icon('messages-square', 'w-6 h-6')}</div>
                <p class="text-sm font-medium text-gray-600 dark:text-gray-300">${S.clearedAt && S.messages.length ? 'История очищена у вас' : 'Пока нет сообщений'}</p>
        <p class="text-xs mt-1">${S.clearedAt && S.messages.length ? 'Новые сообщения появятся здесь. <button type="button" data-act="unclear" class="text-blue-600 dark:text-blue-400 font-semibold hover:underline">Вернуть историю</button>' : 'Напишите команде первым 👋'}</p></div>` });
    }
    const all = [...head, ...items];

    const wanted = new Set(all.map((i) => i.key));
    // удаляем лишнее
    [...box.children].forEach((el) => {
      const key = el.getAttribute('data-key');
      if (!key || !wanted.has(key)) { el.remove(); S.rendered.delete(key); }
    });
    // вставляем/обновляем по порядку
    let cursor = box.firstElementChild;
    all.forEach((item) => {
      let el = cursor && cursor.getAttribute('data-key') === item.key ? cursor : box.querySelector(`:scope > [data-key="${CSS.escape(item.key)}"]`);
      if (el && S.rendered.get(item.key) !== item.html) {
        const fresh = toNode(item);
        if (el === cursor) cursor = fresh;
        el.replaceWith(fresh);
        el = fresh;
      } else if (!el) {
        el = toNode(item);
      }
      if (el === cursor) cursor = cursor.nextElementSibling;
      else box.insertBefore(el, cursor);
      S.rendered.set(item.key, item.html);
    });
        if (typeof lucide !== 'undefined') lucide.createIcons({ root: box });
    if (window.BO) BO.hydrate();

    if (opts.keepOffset) box.scrollTop = box.scrollHeight - fromBottom;
    else if (opts.toBottom || (nearBottom && !opts.noScroll)) box.scrollTop = box.scrollHeight;
    updateScrollButton();
  }

  function toNode(item) {
    const wrap = document.createElement('div');
    wrap.innerHTML = item.html.trim();
    const node = wrap.firstElementChild || document.createElement('div');
    node.setAttribute('data-key', item.key);
    return node;
  }

  // ---------- непрочитанные, значок, заголовок ----------
  function latestTs() {
    let max = 0;
    S.messages.forEach((m) => { if (m.ts > max) max = m.ts; });
    return max;
  }
    const hiddenForMe = (m) => !!S.clearedAt && !m.pending && m.ts && m.ts <= S.clearedAt;
  function unreadCount() {
    return S.messages.filter((m) => !hiddenForMe(m) && m.ts > S.lastReadTs && !m.pending && m.data.user && m.data.user.id !== myId()).length;
  }
  function updateBadge() {
    const n = unreadCount();
    const badge = $('chatBadge');
    if (badge) {
      badge.textContent = n > 99 ? '99+' : String(n);
      badge.classList.toggle('hidden', n === 0);
      badge.classList.remove('animate-pulse');
    }
    refreshTitle();
    updateScrollButton();
  }
  function refreshTitle() {
    const base = document.title.replace(/^\(\d+\+?\)\s/, '');
    const n = unreadCount();
    const next = n ? `(${n > 99 ? '99+' : n}) ${base}` : base;
    if (document.title !== next) document.title = next;
  }

  function markRead() {
    if (!isChatOpen() || !pageVisible()) return;
    const box = $('chatMessages');
    if (box && box.scrollHeight - box.scrollTop - box.clientHeight > 200) return; // пользователь читает историю
    const latest = latestTs();
    if (latest > S.lastReadTs) {
      S.lastReadTs = latest;
      lsSet(LS.read(), String(latest));
      scheduleReadWrite();
    }
    updateBadge();
  }

  function updateScrollButton() {
    const btn = $('chatScrollBtn');
    const box = $('chatMessages');
    if (!btn || !box) return;
    const far = box.scrollHeight - box.scrollTop - box.clientHeight > 300;
    btn.classList.toggle('hidden', !far);
    const n = unreadCount();
    const c = $('chatScrollCount');
    if (c) { c.textContent = n > 99 ? '99+' : String(n); c.classList.toggle('hidden', !n); }
  }

  // ---------- уведомления ----------
  let audioCtx = null;
  function unlockAudio() {
    if (audioCtx || !(window.AudioContext || window.webkitAudioContext)) return;
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { audioCtx = null; }
  }
  const quiet = () => !!(window.BlockoStatus && window.BlockoStatus.quiet()); // «Не беспокоить» — без звука
  function playSound() {
    if (lsGet(LS.sound, '1') !== '1' || !audioCtx || quiet()) return;
    try {
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const t = audioCtx.currentTime;
      [[880, 0], [1320, 0.09]].forEach(([freq, delay]) => {
        const o = audioCtx.createOscillator();
        const g = audioCtx.createGain();
        o.type = 'sine';
        o.frequency.value = freq;
        g.gain.setValueAtTime(0.0001, t + delay);
        g.gain.exponentialRampToValueAtTime(0.12, t + delay + 0.015);
        g.gain.exponentialRampToValueAtTime(0.0001, t + delay + 0.18);
        o.connect(g).connect(audioCtx.destination);
        o.start(t + delay);
        o.stop(t + delay + 0.2);
      });
    } catch (e) { /* звук не обязателен */ }
  }

  const notifySupported = () => 'Notification' in window;
  const notifyEnabled = () => notifySupported() && Notification.permission === 'granted' && lsGet(LS.notify, '1') === '1';

  async function showSystemNotification(m) {
    if (!notifyEnabled()) return;
    const user = userView(m.data.user);
    const title = `${user.name || 'Участник'} · ${(boardData && boardData.title) || 'Blocko'}`;
    const options = {
      body: previewText(m.data),
      tag: `chat-${BOARD_ID}`,
      renotify: true,
      silent: quiet(),
      icon: safeUrl(user.customAvatar) || safeUrl(user.avatar) || undefined,
      data: { url: `board.html?b=${encodeURIComponent(BOARD_ID)}&chat=1`, boardId: BOARD_ID, type: 'chat' },
    };
    try {
      const reg = 'serviceWorker' in navigator ? await navigator.serviceWorker.getRegistration() : null;
      if (reg && reg.showNotification) { await reg.showNotification(title, options); return; }
    } catch (e) { /* ниже — запасной вариант */ }
    try {
      const n = new Notification(title, options);
      n.onclick = () => { window.focus(); openChat(); n.close(); };
    } catch (e) { /* Android без SW не умеет new Notification */ }
  }

  function notifyAbout(newOnes) {
    if (!newOnes.length) return;
    const visibleAndOpen = pageVisible() && isChatOpen();
    const last = newOnes[newOnes.length - 1];
    const mentioned = newOnes.some((m) => (m.data.mentions || []).includes(myId()));
    if (visibleAndOpen) {
      const box = $('chatMessages');
      if (box && box.scrollHeight - box.scrollTop - box.clientHeight > 300) playSound();
      return;
    }
    playSound();
    if (pageVisible()) {
      const user = userView(last.data.user);
      const text = previewText(last.data);
      showSystemToast(`${mentioned ? '@ Вас упомянули · ' : ''}${user.name || 'Сообщение'}`, text.length > 70 ? `${text.slice(0, 70)}…` : text, mentioned ? 'at-sign' : 'message-square', 'text-blue-500', 'bg-blue-50 dark:bg-blue-900/30');
      const badge = $('chatBadge');
      if (badge) { badge.classList.add('animate-pulse'); setTimeout(() => badge.classList.remove('animate-pulse'), 2400); }
    } else {
      showSystemNotification(last);
    }
  }

  function renderNotifyButtons() {
    const bell = $('chatNotifyBtn');
    if (bell) {
      const on = notifyEnabled();
      bell.innerHTML = icon(on ? 'bell' : 'bell-off', 'w-4 h-4');
      bell.title = on ? 'Уведомления включены' : 'Включить уведомления';
      bell.classList.toggle('text-blue-600', on);
      bell.classList.toggle('dark:text-blue-400', on);
    }
    const snd = $('chatSoundBtn');
    if (snd) {
      const on = lsGet(LS.sound, '1') === '1';
      snd.innerHTML = icon(on ? 'volume-2' : 'volume-x', 'w-4 h-4');
      snd.title = on ? 'Звук включён' : 'Звук выключен';
    }
    const banner = $('chatNotifyBanner');
    if (banner) {
      const show = notifySupported() && Notification.permission === 'default' && lsGet(LS.banner) !== '1' && !isLocalBoard;
      banner.classList.toggle('hidden', !show);
    }
    if (typeof lucide !== 'undefined') lucide.createIcons({ root: $('chatSidebar') });
  }

  async function toggleNotifications() {
    unlockAudio();
    if (!notifySupported()) {
      return showSystemToast('Не поддерживается', 'Этот браузер не умеет показывать уведомления. На iPhone добавьте сайт на экран «Домой».', 'bell-off', 'text-amber-500', 'bg-amber-50');
    }
    if (Notification.permission === 'denied') {
      return showSystemToast('Уведомления запрещены', 'Разрешите их в настройках браузера: значок замка слева от адреса сайта → Уведомления.', 'bell-off', 'text-amber-500', 'bg-amber-50');
    }
    if (Notification.permission === 'default') {
      let res = 'default';
      try { res = await Notification.requestPermission(); } catch (e) { res = Notification.permission; }
      lsSet(LS.banner, '1');
      if (res === 'granted') {
        lsSet(LS.notify, '1');
        showSystemToast('Уведомления включены', 'Мы сообщим о новых сообщениях, даже если вкладка свёрнута.', 'bell', 'text-green-500', 'bg-green-50');
      }
      renderNotifyButtons();
      return;
    }
    const next = lsGet(LS.notify, '1') === '1' ? '0' : '1';
    lsSet(LS.notify, next);
    showSystemToast(next === '1' ? 'Уведомления включены' : 'Уведомления выключены', next === '1' ? 'Будем сообщать о новых сообщениях.' : 'Значок с числом новых сообщений останется.', next === '1' ? 'bell' : 'bell-off', 'text-blue-500', 'bg-blue-50');
    renderNotifyButtons();
  }
  function toggleSound() {
    unlockAudio();
    lsSet(LS.sound, lsGet(LS.sound, '1') === '1' ? '0' : '1');
    renderNotifyButtons();
    if (lsGet(LS.sound, '1') === '1') playSound();
  }
  function closeNotifyBanner() { lsSet(LS.banner, '1'); renderNotifyButtons(); }

  // ---------- присутствие: «в сети» и «печатает» ----------
  function presenceWrite(fields) {
    if (S.presenceDisabled || !S.presenceCol || !myId()) return;
    S.presenceCol.doc(myId()).set(fields, { merge: true }).catch((err) => {
      if (err && err.code === 'permission-denied') S.presenceDisabled = true; // правила ещё не обновлены
    });
  }
  function heartbeat(force) {
    if (!pageVisible() && !force) return;
    const now = Date.now();
    if (!force && now - S.lastHeartbeat < HEARTBEAT_MS - 1000) return;
    S.lastHeartbeat = now;
    presenceWrite({ lastActive: now });
  }
  function scheduleReadWrite() {
    if (S.readWriteTimer) return;
    const wait = Math.max(0, READ_WRITE_THROTTLE_MS - (Date.now() - S.lastReadWrite));
    S.readWriteTimer = setTimeout(() => {
      S.readWriteTimer = null;
      S.lastReadWrite = Date.now();
      S.lastHeartbeat = Date.now();
      presenceWrite({ lastReadAt: S.lastReadTs, lastActive: Date.now() });
    }, wait);
  }
  function onTyping() {
    const now = Date.now();
    if (now - S.lastTypingWrite < TYPING_WRITE_EVERY_MS) return;
    S.lastTypingWrite = now;
    S.lastHeartbeat = now;
    presenceWrite({ typingUntil: now + TYPING_TTL_MS, lastActive: now });
  }
  function stopTyping() {
    if (Date.now() - S.lastTypingWrite > TYPING_TTL_MS) return;
    S.lastTypingWrite = 0;
    presenceWrite({ typingUntil: 0 });
  }

  if (window.BlockoStatus) window.BlockoStatus.onChange(() => renderPresence());
  function renderPresence() {
    const now = Date.now();
    const online = [];
    const typing = [];
    S.presence.forEach((p, uid) => {
      if (uid === myId()) return;
      const name = shortName((members()[uid] || {}).name);
      // статус человека (status.js): смайлик рядом с именем
      const BS = window.BlockoStatus;
      const st = BS ? BS.view(BS.get(uid), now) : null;
      if (typeof p.lastActive === 'number' && now - p.lastActive < ONLINE_WINDOW_MS) online.push(st ? `${name} ${st.emoji || '💬'}` : name);
      if (typeof p.typingUntil === 'number' && p.typingUntil > now) typing.push(name);
    });
    const sub = $('chatSubtitle');
    if (sub) {
      if (isLocalBoard) sub.innerHTML = 'Только в облачных проектах';
      else if (online.length) {
        const names = online.length <= 2 ? online.join(', ') : `${online.slice(0, 2).join(', ')} и ещё ${online.length - 2}`;
        sub.innerHTML = `<span class="inline-block w-1.5 h-1.5 rounded-full bg-green-500 mr-1 align-middle"></span>${esc(names)} в сети`;
      } else {
        const count = Object.keys(members()).length;
        sub.textContent = count > 1 ? `${count} участн${count % 10 === 1 && count % 100 !== 11 ? 'ик' : (count % 10 >= 2 && count % 10 <= 4 && (count % 100 < 10 || count % 100 >= 20) ? 'ика' : 'иков')}` : 'Только вы';
      }
    }
    const line = $('chatTyping');
    if (line) {
      if (typing.length) {
        const who = typing.length === 1 ? `${typing[0]} печатает` : typing.length === 2 ? `${typing.join(' и ')} печатают` : 'Несколько человек печатают';
        line.innerHTML = `<span class="chat-typing-dots"><i></i><i></i><i></i></span>${esc(who)}…`;
        line.classList.remove('invisible');
      } else {
        line.classList.add('invisible');
      }
    }
    clearTimeout(S.typingTimer);
    if (typing.length) S.typingTimer = setTimeout(renderPresence, 1500);
  }

  // ---------- подписки ----------
  function subscribeMessages() {
    if (S.unsubMessages) S.unsubMessages();
    S.unsubMessages = S.chatCol.orderBy('timestamp').limitToLast(S.limit + 1)
      .onSnapshot({ includeMetadataChanges: true }, (snap) => {
        const docs = snap.docs;
        S.hasMore = docs.length > S.limit;
        const slice = S.hasMore ? docs.slice(docs.length - S.limit) : docs;
        const fresh = [];
        S.messages = slice.map((doc) => {
          const data = doc.data({ serverTimestamps: 'estimate' });
          const m = { id: doc.id, data, ts: tsOf(data), pending: doc.metadata.hasPendingWrites };
          if (!S.seen.has(doc.id)) {
            S.seen.add(doc.id);
            if (!S.firstLoad && data.user && data.user.id !== myId() && !m.pending && m.ts > S.notifyFloor && m.ts > S.lastReadTs) fresh.push(m);
          }
          S.failed.delete(doc.id);
          return m;
        });
        S.byId = new Map(S.messages.map((m) => [m.id, m]));
        const wasFirst = S.firstLoad;
        S.firstLoad = false;
        if (wasFirst) {
          const stored = Number(lsGet(LS.read(), '0')) || 0;
          if (stored) S.lastReadTs = stored;
          else S.lastReadTs = latestTs(); // первый визит: старое не считаем непрочитанным
          S.unreadAnchor = unreadCount() ? S.lastReadTs : 0;
        }
        const mineNew = snap.docChanges().some((c) => c.type === 'added' && c.doc.metadata.hasPendingWrites);
        render({ toBottom: wasFirst || mineNew, keepOffset: S.keepOffsetOnce });
        S.keepOffsetOnce = false;
        notifyAbout(fresh);
        markRead();
        updateBadge();
        if (wasFirst && S.openChatOnLoad) { S.openChatOnLoad = false; openChat(); }
      }, (err) => {
        console.error('chat listener', err);
        if (err && err.code === 'permission-denied') {
          const box = $('chatMessages');
          if (box) box.innerHTML = '<div class="text-center text-xs text-gray-400 mt-6 px-6">Нет доступа к чату этого проекта.</div>';
        }
      });
  }

  function subscribePresence() {
    if (S.unsubPresence) S.unsubPresence();
    S.unsubPresence = S.presenceCol.onSnapshot((snap) => {
            S.presence = new Map(snap.docs.map((d) => [d.id, d.data()]));
      const mine = S.presence.get(myId());
      if (mine && typeof mine.clearedAt === 'number' && mine.clearedAt !== S.clearedAt) { S.clearedAt = mine.clearedAt; lsSet(LS.cleared(), String(S.clearedAt)); }
      renderPresence();
      render({ noScroll: true }); // галочки «прочитано»
    }, (err) => {
      S.presenceDisabled = true;
      console.warn('presence listener', err && err.code);
    });
  }

  function init(docRef) {
    injectStyles();
    if (S.started) return;
    S.started = true;
        S.chatCol = docRef.collection('chat');
    S.presenceCol = docRef.collection('presence');
    S.clearedAt = Number(lsGet(LS.cleared(), '0')) || 0;
    subscribeMessages();
    subscribePresence();
    heartbeat(true);
    setInterval(() => heartbeat(false), HEARTBEAT_MS);
    setInterval(renderPresence, 30000);
    document.addEventListener('visibilitychange', () => {
      if (pageVisible()) { heartbeat(false); markRead(); } else stopTyping();
    });
    renderNotifyButtons();
  }

  // ---------- отправка ----------
  function buildPayload(fields) {
    const u = me();
    const payload = {
      text: '',
      user: { id: u.id, name: u.name || 'Участник', avatar: u.avatar || null, customAvatar: u.customAvatar || null, badgeStatus: u.badgeStatus || null, badgeConfig: u.badgeConfig || null },
      likes: [],
      clientTs: Date.now(),
      ...fields,
    };
    if (S.replyTo) {
      payload.replyTo = S.replyTo;
      S.replyTo = null;
    }
    return payload;
  }

  function writeMessage(id, payload) {
    const ref = S.chatCol.doc(id);
    S.seen.add(id);
    ref.set({ ...payload, timestamp: FV().serverTimestamp() }).catch((err) => {
      console.error('chat send failed', err);
      S.failed.set(id, payload);
      render({ toBottom: true });
      showSystemToast('Не отправлено', err && err.code === 'permission-denied' ? 'Нет прав писать в этот чат.' : 'Проверьте интернет и нажмите «Повторить».', 'alert-circle', 'text-red-500', 'bg-red-50');
    });
  }

  function send() {
    if (isLocalBoard || !S.chatCol) return;
    const input = $('chatInput');
    if (!input) return;
    const text = input.value.replace(/\s+$/g, '').replace(/^\s*\n/g, '');
    if (!text.trim()) return;
    if (text.length > MAX_TEXT) return showSystemToast('Слишком длинно', `Максимум ${MAX_TEXT} символов.`, 'alert-circle', 'text-amber-500', 'bg-amber-50');

    if (S.editingId) {
      const id = S.editingId;
      const old = S.byId.get(id);
      cancelCompose();
      setInput('');
      if (old && old.data.text === text) return;
      S.chatCol.doc(id).update({ text, editedAt: Date.now(), mentions: extractMentions(text) })
        .catch(() => showSystemToast('Ошибка', 'Не удалось изменить сообщение.', 'alert-circle', 'text-red-500', 'bg-red-50'));
      return;
    }

    const id = S.chatCol.doc().id;
    const payload = buildPayload({ text, mentions: extractMentions(text) });
    setInput('');
    hideReplyBar();
    stopTyping();
    writeMessage(id, payload);
    input.focus({ preventScroll: true });
  }

  function sendSticker(name) {
    if (isLocalBoard || !S.chatCol) return showSystemToast('Офлайн', 'Чат доступен только в облачных проектах.', 'wifi-off', 'text-amber-500', 'bg-amber-50');
    if (!LEGACY_STICKERS[name]) return;
    closeEmoji();
    writeMessage(S.chatCol.doc().id, buildPayload({ sticker: name }));
    hideReplyBar();
  }

  function react(id, emoji) {
    const m = S.byId.get(id);
    if (!m || !myId()) return;
    const uid = myId();
    const current = myReaction(m.data);
    const update = {};
    const reactionsPath = new firebase.firestore.FieldPath('reactions', uid);
    const remove = current === emoji;
    // старый лайк убираем, если пользователь меняет реакцию
    if (((m.data.likes || []).includes(uid))) update.likes = FV().arrayRemove(uid);
    S.pickerFor = null;
    const args = [reactionsPath, remove ? FV().delete() : emoji];
    if (update.likes) args.push('likes', update.likes);
    S.chatCol.doc(id).update(...args).catch((err) => {
      console.error('reaction failed', err);
      showSystemToast('Ошибка', 'Не удалось поставить реакцию.', 'alert-circle', 'text-red-500', 'bg-red-50');
    });
  }

  // ---------- композер ----------
  function setInput(value) {
    const input = $('chatInput');
    if (!input) return;
    input.value = value;
    autosize();
    updateComposerButtons();
  }
  function autosize() {
    const input = $('chatInput');
    if (!input) return;
    input.style.height = 'auto';
    input.style.height = `${Math.min(input.scrollHeight, 140)}px`;
  }
  function updateComposerButtons() {
    const input = $('chatInput');
    const has = !!(input && input.value.trim());
    const mic = $('chatMicBtn');
    const sendBtn = $('chatSendBtn');
        const canRec = canRecord();
    if (mic) mic.classList.toggle('hidden', has || !canRec || !!S.editingId);
    if (sendBtn) sendBtn.classList.toggle('hidden', !has && canRec && !S.editingId);
    const counter = $('chatCounter');
    if (counter) {
      const len = input ? input.value.length : 0;
      counter.textContent = `${len}/${MAX_TEXT}`;
      counter.classList.toggle('hidden', len < MAX_TEXT - 500);
      counter.classList.toggle('text-red-500', len > MAX_TEXT);
    }
  }

  function showBar(kind, title, text) {
    const bar = $('chatReplyBar');
    if (!bar) return;
    $('chatReplyIcon').innerHTML = icon(kind === 'edit' ? 'pencil' : 'reply', 'w-4 h-4');
    $('chatReplyTitle').textContent = title;
    $('chatReplyText').textContent = text;
    bar.classList.remove('hidden');
    if (typeof lucide !== 'undefined') lucide.createIcons({ root: bar });
  }
  function hideReplyBar() { const bar = $('chatReplyBar'); if (bar) bar.classList.add('hidden'); }
  function cancelCompose() {
    if (S.editingId) setInput('');
    S.replyTo = null;
    S.editingId = null;
    hideReplyBar();
    updateComposerButtons();
  }

  function startReply(id) {
    const m = S.byId.get(id);
    if (!m) return;
    const user = userView(m.data.user);
    S.editingId = null;
    S.replyTo = { id, uid: user.id || null, name: user.name || 'Участник', text: previewText(m.data) };
    showBar('reply', `Ответ ${user.id === myId() ? 'себе' : user.name || ''}`, previewText(m.data));
    focusInput();
  }
  function startEdit(id) {
    const m = S.byId.get(id);
    if (!m || !m.data.user || m.data.user.id !== myId() || !m.data.text) return;
    S.replyTo = null;
    S.editingId = id;
    showBar('edit', 'Редактирование', previewText(m.data));
    setInput(m.data.text);
    focusInput(true);
  }
  function focusInput(toEnd) {
    const input = $('chatInput');
    if (!input) return;
    input.focus({ preventScroll: true }); // без этого браузер сдвигает доску, пока панель выезжает
    if (toEnd) input.setSelectionRange(input.value.length, input.value.length);
  }

  function insertAtCaret(text) {
    const input = $('chatInput');
    if (!input) return;
    const start = input.selectionStart ?? input.value.length;
    const end = input.selectionEnd ?? input.value.length;
    input.value = input.value.slice(0, start) + text + input.value.slice(end);
    const pos = start + text.length;
    input.setSelectionRange(pos, pos);
    autosize();
    updateComposerButtons();
    input.focus({ preventScroll: true });
  }

  // ---------- упоминания ----------
  function updateMention() {
    const input = $('chatInput');
    const box = $('chatMentionBox');
    if (!input || !box) return;
    const before = input.value.slice(0, input.selectionStart || 0);
    const match = before.match(/(^|\s)@([^\s@]{0,30})$/);
    if (!match) { closeMention(); return; }
    const q = match[2].toLowerCase();
    const items = Object.entries(members())
      .filter(([uid, u]) => uid !== myId() && u && u.name && u.name.toLowerCase().includes(q))
      .slice(0, 6)
      .map(([uid, u]) => ({ uid, user: { ...u, id: uid } }));
    if (!items.length) { closeMention(); return; }
    S.mention = { open: true, items, index: Math.min(S.mention.index, items.length - 1), start: before.length - match[2].length - 1 };
    box.innerHTML = items.map((it, i) => `<button type="button" data-mention="${i}" class="w-full flex items-center gap-2.5 px-3 py-2 text-left text-sm rounded-lg ${i === S.mention.index ? 'bg-gray-100 dark:bg-gray-800' : 'hover:bg-gray-50 dark:hover:bg-gray-800/60'}">${getAvatarHTML(it.user, 'w-6 h-6')}<span class="truncate text-gray-800 dark:text-gray-100">${esc(it.user.name)}</span></button>`).join('');
    box.classList.remove('hidden');
    if (typeof lucide !== 'undefined') lucide.createIcons({ root: box });
  }
  function closeMention() {
    S.mention.open = false;
    S.mention.index = 0;
    const box = $('chatMentionBox');
    if (box) box.classList.add('hidden');
  }
  function pickMention(i) {
    const it = S.mention.items[i];
    const input = $('chatInput');
    if (!it || !input) return;
    const caret = input.selectionStart || 0;
    const insert = `@${it.user.name} `;
    input.value = input.value.slice(0, S.mention.start) + insert + input.value.slice(caret);
    const pos = S.mention.start + insert.length;
    input.setSelectionRange(pos, pos);
    closeMention();
    autosize();
    updateComposerButtons();
    input.focus({ preventScroll: true });
  }

  // ---------- эмодзи ----------
  function toggleEmoji() {
    const panel = $('chatEmojiPanel');
    if (!panel) return;
    if (!panel.dataset.ready) {
      panel.innerHTML = `<div class="grid grid-cols-8 gap-0.5">${EMOJI_PANEL.map((e) => `<button type="button" data-emoji-insert="${e}" class="h-9 text-xl rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800">${e}</button>`).join('')}</div>
        <div class="flex items-center justify-between mt-2 pt-2 border-t border-gray-100 dark:border-gray-800">
          ${Object.entries(LEGACY_STICKERS).map(([name, cls]) => `<button type="button" data-sticker="${name}" class="p-1.5 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800" title="Отправить стикер">${icon(name, `w-6 h-6 ${cls}`)}</button>`).join('')}
        </div>`;
      panel.dataset.ready = '1';
      if (typeof lucide !== 'undefined') lucide.createIcons({ root: panel });
    }
        toggleAttach(false);
    panel.classList.toggle('hidden');
  }
  function closeEmoji() { const p = $('chatEmojiPanel'); if (p) p.classList.add('hidden'); }

  // ---------- вложения ----------
  function handleAttachment(e) {
        const target = e && e.target;
    const files = target && target.files ? [...target.files] : [];
    const file = files[0];
    if (target && 'value' in target) { try { target.value = ''; } catch (err) { /* объект-заглушка */ } }
    if (files.length > 1) {
      const imgs = files.filter((f) => f.type.startsWith('image/')).slice(0, 10);
      if (isLocalBoard) return showSystemToast('Ограничение', 'Вложения доступны только в облачных проектах.', 'shield-alert', 'text-amber-500', 'bg-amber-50');
      imgs.forEach((f, i) => setTimeout(() => uploadImage(f), i * 120));
      if (files.length > imgs.length) showSystemToast('Только фото', 'Несколько файлов за раз можно отправить, если это фото. Остальные — по одному.', 'info', 'text-blue-500', 'bg-blue-50');
      return;
    }
    if (isLocalBoard) {
      return showSystemToast('Ограничение', 'Вложения доступны только в облачных проектах.', 'shield-alert', 'text-amber-500', 'bg-amber-50');
    }
    if (!file) return;
    if (file.type.startsWith('image/')) { uploadImage(file); return; }
    // До 25 МБ — в хранилище файлов; если оно ещё не включено, в базу помещается до 700 КБ
    if (file.size > MAX_STORED_FILE_BYTES) {
      return showSystemToast('Лимит превышен', 'Файл слишком большой. Максимум 25 МБ.', 'alert-circle', 'text-red-500', 'bg-red-50');
    }
    window.pendingChatFile = file;
    const el = $('fileTypeModal');
    if (el) { el.classList.remove('hidden'); setTimeout(() => el.classList.remove('opacity-0'), 10); }
  }

  async function uploadImage(file) {
    if (!navigator.onLine) {
      return showSystemToast('Офлайн', 'Отправка картинок недоступна без интернета.', 'wifi-off', 'text-amber-500', 'bg-amber-50');
    }
    if (file.size > 16 * 1024 * 1024) return showSystemToast('Лимит превышен', 'Картинка больше 16 МБ.', 'alert-circle', 'text-red-500', 'bg-red-50');
    const id = S.chatCol.doc().id;
    const preview = URL.createObjectURL(file);
    const replyTo = S.replyTo;
    S.replyTo = null;
    hideReplyBar();
    S.uploads.set(id, { kind: 'image', name: file.name, preview, ts: Date.now() });
    render({ toBottom: true });
    try {
      const up = await BlockoBilling.uploadImage(file, { kind: 'chat-image', boardId: BOARD_ID });
      S.uploads.delete(id);
      if (replyTo) S.replyTo = replyTo;
      writeMessage(id, buildPayload({ attachment: { type: 'image', url: up.url, name: file.name } }));
    } catch (err) {
      S.uploads.delete(id);
      render();
      if (err && err.handled) return;
      showSystemToast('Ошибка', (err && err.message) || 'Не удалось загрузить картинку.', 'alert-circle', 'text-red-500', 'bg-red-50');
    } finally {
      setTimeout(() => URL.revokeObjectURL(preview), 30000);
    }
  }

  async function confirmFile(retentionType) {
    const file = window.pendingChatFile;
    window.pendingChatFile = null;
    if (!file) return;
    if (typeof closeFileTypeModal === 'function') closeFileTypeModal();
    const id = S.chatCol.doc().id;
    const size = `${(file.size / 1024).toFixed(1)} KB`;
    S.uploads.set(id, { kind: 'file', name: file.name, size, ts: Date.now() });
    render({ toBottom: true });
    try {
      let expiresAtStored = null;
      if (retentionType === '1day') expiresAtStored = Date.now() + 864e5;
      if (retentionType === '7days') expiresAtStored = Date.now() + 7 * 864e5;
      // Хранилище файлов (R2): файл до 25 МБ. null — ещё не включено, сохраняем в базу, как раньше
      const stored = window.BlockoBilling ? await BlockoBilling.uploadFile(file, { kind: 'chat-file', boardId: BOARD_ID }) : null;
      if (stored) {
        S.uploads.delete(id);
        writeMessage(id, buildPayload({ attachment: { type: 'file', url: stored.url, name: file.name, size, retention: retentionType, expiresAt: expiresAtStored } }));
        return;
      }
      if (file.size > MAX_CHAT_FILE_BYTES) {
        S.uploads.delete(id);
        render();
        showSystemToast('Лимит превышен', 'Файл слишком большой. Максимум 700 КБ.', 'alert-circle', 'text-red-500', 'bg-red-50');
        return;
      }
      const base64 = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
      });
      let expiresAt = null;
      if (retentionType === '1day') expiresAt = Date.now() + 864e5;
      if (retentionType === '7days') expiresAt = Date.now() + 7 * 864e5;
      S.uploads.delete(id);
      writeMessage(id, buildPayload({ attachment: { type: 'file', url: base64, name: file.name, size, retention: retentionType, expiresAt } }));
    } catch (err) {
      S.uploads.delete(id);
      render();
      if (err && err.handled) return;
      showSystemToast('Ошибка', (err && err.message) || 'Не удалось обработать файл.', 'alert-circle', 'text-red-500', 'bg-red-50');
    }
  }

  function downloadAndBurn(id) {
    const m = S.byId.get(id);
    if (!m || !m.data.attachment) return;
    const url = safeUrl(m.data.attachment.url, { allowData: true });
    if (!url) return;
    const a = document.createElement('a');
    a.href = url;
    a.download = String(m.data.attachment.name || 'file');
    document.body.appendChild(a);
    a.click();
    a.remove();
    // Удаляет сервер: по правилам базы участник не может удалить чужое сообщение
    const direct = () => S.chatCol.doc(id).delete();
    const run = (typeof BlockoAPI !== 'undefined')
      ? BlockoAPI.call('burnChatFile', { boardId: BOARD_ID, msgId: id }, direct)
      : direct();
    Promise.resolve(run).catch(() => direct().catch(() => {}));
  }

  // Файлы «на 1 день / 7 дней»: когда срок вышел, просим сервер удалить сам файл (в чате остаётся отметка)
  const purgeQueue = new Set();
  const purgeSent = new Set();
  let purgeTimer = null;
  function queueExpiredPurge(id) {
    if (purgeSent.has(id) || typeof BlockoAPI === 'undefined') return;
    purgeQueue.add(id);
    clearTimeout(purgeTimer);
    purgeTimer = setTimeout(() => {
      const ids = [...purgeQueue].slice(0, 25);
      ids.forEach((x) => { purgeQueue.delete(x); purgeSent.add(x); });
      if (ids.length) BlockoAPI.call('purgeExpiredChatFiles', { boardId: BOARD_ID, msgIds: ids }).catch(() => {});
    }, 1500);
  }

      // ---------- меню «⋯»: очистка чата ----------
  const isBoardOwner = () => !!(boardData && boardData.owner === myId());
  function toggleMenu(force) {
    const menu = $('chatMenu');
    const btn = $('chatMenuBtn');
    if (!menu || isLocalBoard) return;
    const open = typeof force === 'boolean' ? force : menu.classList.contains('hidden');
    if (open) {
      toggleAttach(false); closeEmoji();
      const items = [
        ['clear-mine', 'eraser', '#64748b', 'Удалить мои сообщения', 'У всех участников, без возврата'],
        S.clearedAt
          ? ['unclear', 'history', '#2563eb', 'Вернуть историю', 'Снова показать скрытые сообщения']
          : ['clear-self', 'eye-off', '#2563eb', 'Очистить чат у себя', 'Скрыть историю только для вас'],
        isBoardOwner() ? ['clear-all', 'trash-2', '#ef4444', 'Очистить чат для всех', 'Владелец: удалить все сообщения'] : null,
      ].filter(Boolean);
      menu.innerHTML = items.map(([k, ic, color, t, sub]) => `<button type="button" role="menuitem" data-menu="${k}"${k === 'clear-all' ? ' class="is-danger"' : ''}><span class="ic" style="background:${color}">${icon(ic)}</span><span class="min-w-0"><b>${t}</b><small>${sub}</small></span></button>`).join('');
      if (typeof lucide !== 'undefined') lucide.createIcons({ root: menu });
    }
    menu.classList.toggle('hidden', !open);
    if (btn) { btn.setAttribute('aria-expanded', String(open)); btn.classList.toggle('bg-gray-100', open); btn.classList.toggle('dark:bg-gray-800', open); }
  }
  function setClearedAt(ts) {
    S.clearedAt = ts;
    lsSet(LS.cleared(), String(ts));
    presenceWrite({ clearedAt: ts });
    S.unreadAnchor = 0;
    render({ toBottom: true });
    updateBadge();
  }
  // Удаляем пачками (не больше 400 за раз), пока есть что удалять
  async function deleteWhere(query, onProgress) {
    let total = 0;
    for (let guard = 0; guard < 100; guard++) {
      const snap = await query.limit(400).get();
      if (snap.empty) break;
      const batch = firebase.firestore().batch();
      snap.docs.forEach((d) => batch.delete(d.ref));
      await batch.commit();
      total += snap.size;
      if (onProgress) onProgress(total);
      if (snap.size < 400) break;
    }
    return total;
  }
  function confirmThen(title, text, btn, danger, fn) {
    if (typeof openConfirmModal === 'function') openConfirmModal(title, text, btn, danger, fn); else if (window.confirm(`${title}\n${text}`)) fn();
  }
  async function runClean(kind) {
    if (S.cleaning) return;
    S.cleaning = true;
    try {
      if (kind === 'clear-mine') {
        const n = await deleteWhere(S.chatCol.where('user.id', '==', myId()));
        showSystemToast('Готово', n ? `Удалено ваших сообщений: ${n}.` : 'Ваших сообщений в чате нет.', 'eraser', 'text-blue-500', 'bg-blue-50');
      } else if (kind === 'clear-all') {
        const n = await deleteWhere(S.chatCol.orderBy('timestamp'));
        if (typeof logActivity === 'function') logActivity('Очистил(а) чат проекта', 'trash-2');
        showSystemToast('Чат очищен', `Удалено сообщений: ${n}. Участники увидят пустой чат.`, 'trash-2', 'text-red-500', 'bg-red-50');
      }
    } catch (err) {
      console.error('chat clean', err);
      showSystemToast('Не получилось', err && err.code === 'permission-denied' ? 'Нет прав на это действие.' : 'Проверьте интернет и попробуйте ещё раз.', 'alert-circle', 'text-red-500', 'bg-red-50');
    } finally { S.cleaning = false; }
  }
  function pickMenu(kind) {
    toggleMenu(false);
    if (kind === 'clear-self') {
      confirmThen('Очистить чат у себя?', 'История пропадёт только у вас — у остальных всё останется. Вернуть можно в этом же меню.', 'Очистить', false, () => {
        setClearedAt(Math.max(latestTs(), Date.now()));
        showSystemToast('История скрыта', 'У других участников ничего не изменилось.', 'eye-off', 'text-blue-500', 'bg-blue-50');
      });
    } else if (kind === 'unclear') {
      setClearedAt(0);
    } else if (kind === 'clear-mine') {
      const n = S.messages.filter((m) => m.data.user && m.data.user.id === myId()).length;
      confirmThen('Удалить ваши сообщения?', `Все ваши сообщения${n ? ` (загружено ${n})` : ''} исчезнут у всех участников. Вернуть их будет нельзя.`, 'Удалить мои', true, () => runClean('clear-mine'));
    } else if (kind === 'clear-all' && isBoardOwner()) {
      confirmThen('Очистить чат для всех?', 'Все сообщения, фото, файлы и голосовые будут удалены у всех участников проекта. Действие нельзя отменить.', 'Очистить для всех', true, () => runClean('clear-all'));
    }
  }

  // ---------- меню «Прикрепить» ----------
  const canRecord = () => !!(window.MediaRecorder && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
  function attachItems() {
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    return [
      ['photo', 'image', '#2563eb', 'Фото', 'Из галереи, можно несколько'],
      coarse ? ['camera', 'camera', '#0ea5e9', 'Камера', 'Сфотографировать сейчас'] : null,
      ['file', 'file-text', '#7c3aed', 'Файл', 'Документ, таблица, архив — до 25 МБ'],
            canRecord() ? ['voice', 'mic', '#10b981', 'Голосовое', 'Запишите сообщение голосом'] : null,
    ].filter(Boolean);
  }
  function toggleAttach(force) {
    const menu = $('chatAttachMenu');
    const btn = $('chatAttachBtn');
    if (!menu || isLocalBoard) return;
    const open = typeof force === 'boolean' ? force : menu.classList.contains('hidden');
    if (open) {
      closeEmoji();
      menu.innerHTML = attachItems().map(([k, ic, color, t, sub]) => `<button type="button" role="menuitem" data-attach="${k}"><span class="ic" style="background:${color}">${icon(ic)}</span><span class="min-w-0"><b>${t}</b><small>${sub}</small></span></button>`).join('');
      if (typeof lucide !== 'undefined') lucide.createIcons({ root: menu });
    }
    menu.classList.toggle('hidden', !open);
    if (btn) { btn.setAttribute('aria-expanded', String(open)); btn.classList.toggle('text-blue-600', open); btn.classList.toggle('bg-gray-100', open); btn.classList.toggle('dark:bg-gray-800', open); }
    if (open) { const first = menu.querySelector('button'); if (first && !window.matchMedia('(pointer: coarse)').matches) first.focus({ preventScroll: true }); }
  }
  function pickAttach(kind) {
    toggleAttach(false);
    if (kind === 'photo') $('chatFilePhoto').click();
    else if (kind === 'camera') $('chatFileCamera').click();
    else if (kind === 'file') $('chatFileAny').click();
    else if (kind === 'voice') startRecord();
  }

  // ---------- голосовые сообщения ----------
  const REC = { rec: null, stream: null, ctx: null, an: null, chunks: [], peaks: [], t0: 0, timer: 0, send: false, mime: '' };
  const REC_MAX = 300;
  function recUi(on) {
    const bar = $('chatRecBar');
    const row = $('chatComposeRow');
    if (bar) bar.classList.toggle('hidden', !on);
    if (row) row.classList.toggle('hidden', on);
    if (on && typeof lucide !== 'undefined') lucide.createIcons({ root: bar });
  }
  function drawRec() {
    const cv = $('chatRecWave');
    if (!cv) return;
    const g = cv.getContext('2d');
    const dpr = window.devicePixelRatio || 1;
    const W = cv.clientWidth, H = cv.clientHeight;
    if (!W) return;
    if (cv.width !== Math.round(W * dpr)) { cv.width = Math.round(W * dpr); cv.height = Math.round(H * dpr); }
    g.setTransform(dpr, 0, 0, dpr, 0, 0);
    g.clearRect(0, 0, W, H);
    g.fillStyle = getComputedStyle(cv).color;
    const bw = 3, gap = 2, n = Math.floor(W / (bw + gap));
    const src = REC.peaks.slice(-n);
    src.forEach((v, i) => {
      const h = Math.max(3, Math.min(1, v * 2.6) * (H - 2));
      const x = W - (src.length - i) * (bw + gap);
      g.beginPath(); if (g.roundRect) g.roundRect(x, (H - h) / 2, bw, h, 1.5); else g.rect(x, (H - h) / 2, bw, h); g.fill();
    });
  }
  function recTick() {
    if (REC.an) {
      const buf = new Uint8Array(REC.an.fftSize);
      REC.an.getByteTimeDomainData(buf);
      let sum = 0; for (const v of buf) { const x = (v - 128) / 128; sum += x * x; }
      REC.peaks.push(Math.sqrt(sum / buf.length));
      drawRec();
    }
    const sec = (Date.now() - REC.t0) / 1000;
    const t = $('chatRecTime'); if (t) t.textContent = fmtDur(sec);
    if (sec >= REC_MAX) sendRecord();
  }
  async function startRecord() {
    if (isLocalBoard || !S.chatCol) return showSystemToast('Офлайн', 'Голосовые доступны в облачных проектах.', 'wifi-off', 'text-amber-500', 'bg-amber-50');
    if (!canRecord()) return showSystemToast('Не поддерживается', 'Этот браузер не умеет записывать звук.', 'mic-off', 'text-red-500', 'bg-red-50');
    if (REC.rec) return;
    try {
      REC.stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
    } catch (e) {
      return showSystemToast('Нет доступа к микрофону', 'Разрешите микрофон для blocko.cloud в настройках браузера.', 'mic-off', 'text-red-500', 'bg-red-50');
    }
    const mime = ['audio/webm;codecs=opus', 'audio/mp4', 'audio/webm', 'audio/ogg;codecs=opus'].find((x) => MediaRecorder.isTypeSupported && MediaRecorder.isTypeSupported(x)) || '';
    try { REC.rec = new MediaRecorder(REC.stream, mime ? { mimeType: mime, audioBitsPerSecond: 48000 } : undefined); } catch (e) { REC.rec = new MediaRecorder(REC.stream); }
    REC.mime = REC.rec.mimeType || mime || 'audio/webm';
    REC.chunks = []; REC.peaks = []; REC.send = false;
    try {
      const AC = window.AudioContext || window.webkitAudioContext;
      REC.ctx = new AC(); REC.an = REC.ctx.createAnalyser(); REC.an.fftSize = 1024;
      REC.ctx.createMediaStreamSource(REC.stream).connect(REC.an);
    } catch (e) { REC.an = null; }
    REC.rec.ondataavailable = (e) => { if (e.data && e.data.size) REC.chunks.push(e.data); };
    REC.rec.onstop = onRecStop;
    REC.rec.start(250);
    REC.t0 = Date.now();
    REC.timer = setInterval(recTick, 90);
    recUi(true);
    recTick();
    if (navigator.vibrate) navigator.vibrate(12);
    onTyping();
  }
  function recRelease() {
    clearInterval(REC.timer);
    if (REC.stream) REC.stream.getTracks().forEach((t) => t.stop());
    if (REC.ctx) REC.ctx.close().catch(() => {});
    REC.stream = null; REC.ctx = null; REC.an = null;
  }
  function stopRec(send) {
    if (!REC.rec) return;
    REC.send = send;
    if (REC.rec.state !== 'inactive') REC.rec.stop(); else onRecStop();
    recRelease();
    recUi(false);
  }
  const cancelRecord = () => stopRec(false);
  const sendRecord = () => stopRec(true);
  function onRecStop() {
    const dur = (Date.now() - REC.t0) / 1000;
    const chunks = REC.chunks;
    const send = REC.send;
    const mime = (REC.mime || 'audio/webm').split(';')[0];
    const peaks = REC.peaks.length ? REC.peaks : [0.3];
    REC.rec = null; REC.chunks = [];
    if (!send) return;
    if (dur < 0.8 || !chunks.length) return showSystemToast('Слишком коротко', 'Нажмите на микрофон и говорите, затем — «Отправить».', 'mic', 'text-amber-500', 'bg-amber-50');
    const N = 36;
    const wave = Array.from({ length: N }, (_, i) => { const a = Math.floor(i * peaks.length / N); const b = Math.max(a + 1, Math.floor((i + 1) * peaks.length / N)); return Math.max(...peaks.slice(a, b)); });
    const mx = Math.max(0.01, ...wave);
    uploadVoice(new Blob(chunks, { type: mime }), Math.round(dur * 10) / 10, wave.map((v) => Math.round(Math.sqrt(v / mx) * 100)));
  }
  async function uploadVoice(blob, duration, wave) {
    const id = S.chatCol.doc().id;
    const replyTo = S.replyTo; S.replyTo = null; hideReplyBar();
    S.uploads.set(id, { kind: 'voice', name: 'voice', duration, ts: Date.now() });
    render({ toBottom: true });
    try {
      const ext = /mp4|aac/.test(blob.type) ? 'm4a' : /ogg/.test(blob.type) ? 'ogg' : 'webm';
      const file = new File([blob], `voice-${Date.now()}.${ext}`, { type: blob.type || 'audio/webm' });
      let url = '';
      const stored = window.BlockoBilling ? await BlockoBilling.uploadFile(file, { kind: 'chat-file', boardId: BOARD_ID }) : null;
      if (stored && stored.url) url = stored.url;
      else {
        if (blob.size > MAX_CHAT_FILE_BYTES) throw new Error('Голосовое слишком длинное — запишите покороче (до 1–2 минут).');
        url = await new Promise((res, rej) => { const r = new FileReader(); r.onload = () => res(r.result); r.onerror = () => rej(r.error); r.readAsDataURL(blob); });
      }
      S.uploads.delete(id);
      if (replyTo) S.replyTo = replyTo;
      writeMessage(id, buildPayload({ attachment: { type: 'voice', url, duration, wave, mime: blob.type, name: file.name } }));
    } catch (err) {
      S.uploads.delete(id);
      render();
      if (err && err.handled) return;
      showSystemToast('Не отправлено', (err && err.message) || 'Не удалось отправить голосовое.', 'alert-circle', 'text-red-500', 'bg-red-50');
    }
  }

  // ---------- сообщение → задача ----------
  function messageToTask(id) {
    const m = S.byId.get(id);
    if (!m || !m.data.text) return;
    const col = document.querySelector('#board .board-column[data-id]');
    if (!col) return showSystemToast('Нет колонки', 'Создайте колонку на доске, чтобы добавлять задачи.', 'columns-3', 'text-amber-500', 'bg-amber-50');
    const text = String(m.data.text).trim();
    const firstLine = text.split('\n')[0].replace(/\s+/g, ' ');
    const title = firstLine.length > 120 ? `${firstLine.slice(0, 117)}…` : firstLine;
    const user = userView(m.data.user);
    const rest = text.length > title.length ? text : '';
    quickAddCard(col.dataset.id);
    const ti = $('quickAddInput'), de = $('quickAddDesc');
    if (ti) ti.value = title;
    if (de) de.value = `${rest ? `${rest}\n\n` : ''}— из чата: ${user.name || 'участник'}, ${new Date(m.ts || Date.now()).toLocaleString('ru-RU', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}`;
  }

  // ---------- действия с сообщениями ----------
  function deleteMessage(id) {
    const run = () => S.chatCol.doc(id).delete().catch(() => showSystemToast('Ошибка', 'Не удалось удалить сообщение.', 'alert-circle', 'text-red-500', 'bg-red-50'));
    if (typeof openConfirmModal === 'function') openConfirmModal('Удалить сообщение?', 'Сообщение исчезнет у всех участников.', 'Удалить', true, run);
    else run();
  }
  // Прокрутка только ленты сообщений: scrollIntoView прокручивал бы и доску под чатом
  function scrollBoxTo(el, align) {
    const box = $('chatMessages');
    if (!box || !el) return;
    const top = el.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
    box.scrollTo({ top: align === 'center' ? top - box.clientHeight / 2 + el.offsetHeight / 2 : top - 8, behavior: align === 'center' ? 'smooth' : 'auto' });
  }

  function jumpTo(id) {
    const row = $(`msg_${id}`);
    if (!row) return showSystemToast('Сообщение не загружено', 'Нажмите «Показать предыдущие сообщения» вверху чата.', 'info', 'text-blue-500', 'bg-blue-50');
    scrollBoxTo(row, 'center');
    row.classList.remove('flash');
    void row.offsetWidth;
    row.classList.add('flash');
  }

  function onMessagesClick(e) {
    const actEl = e.target.closest('[data-act]');
    const row = e.target.closest('.chat-row');
    const id = row && row.getAttribute('data-id');
    if (actEl) {
      const act = actEl.getAttribute('data-act');
      e.preventDefault();
            if (act === 'more') { S.limit += PAGE_SIZE; S.keepOffsetOnce = true; subscribeMessages(); return; }
      if (act === 'unclear') { setClearedAt(0); return; }
      if (!id) return;
      if (act === 'picker') { S.pickerFor = S.pickerFor === id ? null : id; S.activeRowId = id; render({ noScroll: true }); return; }
      if (act === 'react') { S.activeRowId = null; react(id, actEl.getAttribute('data-emoji')); return; }
      if (act === 'reply') { S.activeRowId = null; S.pickerFor = null; render({ noScroll: true }); startReply(id); return; }
      if (act === 'edit') { S.activeRowId = null; render({ noScroll: true }); startEdit(id); return; }
      if (act === 'copy') {
        const m = S.byId.get(id);
        if (m && navigator.clipboard) navigator.clipboard.writeText(m.data.text || '').then(() => showSystemToast('Скопировано', 'Текст сообщения в буфере обмена.', 'copy', 'text-blue-500', 'bg-blue-50'));
        S.activeRowId = null; render({ noScroll: true });
        return;
      }
      if (act === 'delete') { S.activeRowId = null; render({ noScroll: true }); deleteMessage(id); return; }
      if (act === 'jump') { jumpTo(actEl.getAttribute('data-target')); return; }
            if (act === 'image') {
        const src = actEl.getAttribute('src');
        if (src && typeof openFullscreenImage === 'function') openFullscreenImage(src); else if (src) window.open(src, '_blank', 'noopener');
        return;
      }
      if (act === 'task') { S.activeRowId = null; S.pickerFor = null; render({ noScroll: true }); messageToTask(id); return; }
      if (act === 'burn') { downloadAndBurn(id); return; }
      if (act === 'retry') {
        const payload = S.failed.get(id);
        if (payload) { S.failed.delete(id); render(); writeMessage(id, payload); }
        return;
      }
      if (act === 'discard') { S.failed.delete(id); render(); return; }
      return;
    }
    if (e.target.closest('a')) return;
    // Нажатие на сообщение (телефон): показать панель действий
        if (row && !row.classList.contains('failed')) {
      const same = S.activeRowId === id;
      S.activeRowId = same ? null : id;
      // Телефон: одно касание открывает и реакции, и действия — как в мессенджерах
      if (window.matchMedia('(hover: none)').matches && S.byId.has(id)) {
        S.pickerFor = same ? null : id;
        render({ noScroll: true });
        // Реакции сверху и кнопки снизу должны быть видны целиком
        const r = $(`msg_${id}`), box = $('chatMessages');
        if (r && box && !same) {
          const rb = r.getBoundingClientRect(), bb = box.getBoundingClientRect();
          const below = rb.bottom - bb.bottom + 10, above = bb.top - (rb.top - 60);
          if (below > 0) box.scrollBy({ top: below, behavior: 'smooth' }); else if (above > 0) box.scrollBy({ top: -above, behavior: 'smooth' });
        }
        return;
      }
      if (S.pickerFor) { S.pickerFor = null; render({ noScroll: true }); return; }
      $('chatMessages').querySelectorAll('.chat-row.is-active').forEach((el) => el.classList.remove('is-active'));
      if (!same) row.classList.add('is-active');
    } else if (S.activeRowId || S.pickerFor) {
      S.activeRowId = null; S.pickerFor = null; render({ noScroll: true });
    }
  }

  // ---------- открыть чат ----------
  function openChat() {
    if (!isChatOpen() && typeof window.toggleChat === 'function') window.toggleChat();
  }
  function onOpened() {
    unlockAudio();
    renderNotifyButtons();
    renderPresence();
    const box = $('chatMessages');
    if (box) {
      // Разделитель «Новые сообщения» показываем с того места, где остановились
      S.unreadAnchor = unreadCount() ? S.lastReadTs : 0;
      render({ toBottom: true });
      const divider = box.querySelector('[data-key="unread_divider"]');
      if (divider) scrollBoxTo(divider, 'start');
    }
    // Фокус — после того как панель доехала (анимация 300 мс)
    setTimeout(() => { markRead(); if (window.matchMedia('(pointer: fine)').matches && isChatOpen()) focusInput(); }, 320);
  }

  // ---------- голосовой ввод ----------
  let recognition = null;
  let listening = false;
  function toggleVoice() {
    if (isLocalBoard) return showSystemToast('Офлайн', 'Голосовой ввод недоступен в локальных досках.', 'wifi-off', 'text-amber-500', 'bg-amber-50');
    const micBtn = $('chatMicBtn');
    const input = $('chatInput');
    if (listening && recognition) { recognition.stop(); return; }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) return showSystemToast('Не поддерживается', 'Голосовой ввод не поддерживается этим браузером.', 'mic-off', 'text-red-500', 'bg-red-50');
    recognition = new SR();
    recognition.lang = 'ru-RU';
    recognition.interimResults = true;
    const initial = input.value ? `${input.value} ` : '';
    recognition.onstart = () => { listening = true; micBtn.classList.add('text-red-500', 'animate-pulse'); };
    recognition.onresult = (event) => {
      let t = '';
      for (let i = event.resultIndex; i < event.results.length; i++) t += event.results[i][0].transcript;
      input.value = initial + t;
      autosize();
    };
    recognition.onend = () => {
      listening = false;
      micBtn.classList.remove('text-red-500', 'animate-pulse');
      updateComposerButtons();
    };
    try { recognition.start(); } catch (e) { console.error(e); }
  }

  // ---------- привязка к DOM ----------
  function bindDom() {
    injectStyles();
    const input = $('chatInput');
    const box = $('chatMessages');
    if (!input || !box || input.dataset.bound) return;
    input.dataset.bound = '1';
    const coarse = window.matchMedia('(pointer: coarse)').matches;

    input.addEventListener('keydown', (e) => {
      if (S.mention.open) {
        if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
          e.preventDefault();
          const n = S.mention.items.length;
          S.mention.index = (S.mention.index + (e.key === 'ArrowDown' ? 1 : n - 1)) % n;
          updateMention();
          return;
        }
        if (e.key === 'Enter' || e.key === 'Tab') { e.preventDefault(); pickMention(S.mention.index); return; }
        if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); closeMention(); return; }
      }
      if (e.key === 'Enter' && !e.shiftKey && !e.isComposing && !coarse) { e.preventDefault(); send(); return; }
      if (e.key === 'Escape' && (S.replyTo || S.editingId)) { e.preventDefault(); e.stopPropagation(); cancelCompose(); return; }
      if (e.key === 'ArrowUp' && !input.value) {
        const lastMine = [...S.messages].reverse().find((m) => m.data.user && m.data.user.id === myId() && m.data.text && !m.data.sticker);
        if (lastMine) { e.preventDefault(); startEdit(lastMine.id); }
      }
    });
    input.addEventListener('input', () => {
      autosize();
      updateComposerButtons();
      updateMention();
      if (input.value.trim() && !S.editingId) onTyping();
    });
    input.addEventListener('click', updateMention);
    input.addEventListener('blur', () => setTimeout(closeMention, 150));
    input.addEventListener('paste', (e) => {
      const files = e.clipboardData && e.clipboardData.files;
      if (files && files.length && files[0].type.startsWith('image/')) {
        e.preventDefault();
        handleAttachment({ target: { files: [files[0]] } });
      }
    });

    // Страховка: контейнер, в котором лежат доска и шторки, не должен прокручиваться
    const holder = $('chatSidebar') && $('chatSidebar').parentElement;
    if (holder && holder !== document.body) {
      holder.addEventListener('scroll', () => { if (holder.scrollLeft || holder.scrollTop) { holder.scrollLeft = 0; holder.scrollTop = 0; } }, { passive: true });
    }

    box.addEventListener('click', onMessagesClick);
    box.addEventListener('dblclick', (e) => {
      const row = e.target.closest('.chat-row');
      if (!row || e.target.closest('[data-act],a') || row.classList.contains('failed')) return;
      const id = row.getAttribute('data-id');
      if (S.byId.has(id) && !myReaction(S.byId.get(id).data)) react(id, '❤️');
    });
    box.addEventListener('scroll', () => { updateScrollButton(); if (box.scrollHeight - box.scrollTop - box.clientHeight < 60) markRead(); }, { passive: true });

    const mention = $('chatMentionBox');
    if (mention) mention.addEventListener('mousedown', (e) => { const b = e.target.closest('[data-mention]'); if (b) { e.preventDefault(); pickMention(Number(b.getAttribute('data-mention'))); } });
    const emoji = $('chatEmojiPanel');
    if (emoji) {
      emoji.addEventListener('click', (e) => {
        const ins = e.target.closest('[data-emoji-insert]');
        if (ins) { insertAtCaret(ins.getAttribute('data-emoji-insert')); return; }
        const st = e.target.closest('[data-sticker]');
        if (st) sendSticker(st.getAttribute('data-sticker'));
      });
    }
            const chatMenu = $('chatMenu');
    if (chatMenu) chatMenu.addEventListener('click', (e) => { const b = e.target.closest('[data-menu]'); if (b) pickMenu(b.getAttribute('data-menu')); });
    const attach = $('chatAttachMenu');
    if (attach) attach.addEventListener('click', (e) => { const b = e.target.closest('[data-attach]'); if (b) pickAttach(b.getAttribute('data-attach')); });
    document.addEventListener('keydown', (e) => {
            if (e.key !== 'Escape') return;
      if (chatMenu && !chatMenu.classList.contains('hidden')) { e.preventDefault(); e.stopPropagation(); toggleMenu(false); $('chatMenuBtn').focus(); return; }
      if (attach && !attach.classList.contains('hidden')) { e.preventDefault(); e.stopPropagation(); toggleAttach(false); $('chatAttachBtn').focus(); return; }
      if (REC.rec) { e.preventDefault(); e.stopPropagation(); cancelRecord(); }
    }, true);
    // Перетащите файл или фото прямо в чат
    const side = $('chatSidebar');
    if (side) {
      const drop = document.createElement('div');
      drop.className = 'chat-drop';
      drop.innerHTML = `${icon('upload', 'w-8 h-8')}<span>Отпустите, чтобы отправить</span>`;
      side.appendChild(drop);
      let depth = 0;
      const hasFiles = (e) => e.dataTransfer && [...(e.dataTransfer.types || [])].includes('Files');
      side.addEventListener('dragenter', (e) => { if (!hasFiles(e) || isLocalBoard) return; e.preventDefault(); depth++; drop.classList.add('on'); if (typeof lucide !== 'undefined') lucide.createIcons({ root: drop }); });
      side.addEventListener('dragover', (e) => { if (hasFiles(e)) { e.preventDefault(); e.stopPropagation(); } });
      side.addEventListener('dragleave', (e) => { if (!hasFiles(e)) return; depth = Math.max(0, depth - 1); if (!depth) drop.classList.remove('on'); });
      side.addEventListener('drop', (e) => {
        if (!hasFiles(e)) return;
        e.preventDefault(); e.stopPropagation();
        depth = 0; drop.classList.remove('on');
        if (!isLocalBoard) handleAttachment({ target: { files: e.dataTransfer.files } });
      });
    }
    document.addEventListener('click', (e) => {
      if (!document.body.contains(e.target)) return; // узел уже перерисован
            if (attach && !attach.classList.contains('hidden') && !e.target.closest('#chatAttachMenu,#chatAttachBtn')) toggleAttach(false);
      if (chatMenu && !chatMenu.classList.contains('hidden') && !e.target.closest('#chatMenu,#chatMenuBtn')) toggleMenu(false);
      const panel = $('chatEmojiPanel');
      if (panel && !panel.classList.contains('hidden') && !e.target.closest('#chatEmojiPanel,#chatEmojiBtn')) closeEmoji();
      if ((S.activeRowId || S.pickerFor) && !e.target.closest('#chatMessages')) { S.activeRowId = null; S.pickerFor = null; render({ noScroll: true }); }
    });
    ['pointerdown', 'keydown'].forEach((ev) => document.addEventListener(ev, unlockAudio, { once: true, passive: true }));

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', (e) => {
        if (e.data && e.data.type === 'blocko-open-chat' && (!e.data.boardId || e.data.boardId === BOARD_ID)) openChat();
      });
    }

    if (typeof isLocalBoard !== 'undefined' && isLocalBoard) {
      input.disabled = true;
      input.placeholder = 'Чат доступен в облачных проектах';
      box.innerHTML = `<div class="flex-1 flex flex-col items-center justify-center text-center py-12 px-6 text-gray-400">
        <div class="w-12 h-12 rounded-2xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center mb-3">${icon('cloud-off', 'w-6 h-6')}</div>
        <p class="text-sm font-medium text-gray-600 dark:text-gray-300">Это локальная доска</p>
        <p class="text-xs mt-1">Чат команды работает в облачных проектах.</p></div>`;
      ['chatSendBtn', 'chatMicBtn', 'chatEmojiBtn', 'chatAttachBtn', 'chatMenuBtn'].forEach((bid) => { const b = $(bid); if (b) { b.setAttribute('disabled', ''); b.classList.add('opacity-40', 'pointer-events-none'); } });
      if (typeof lucide !== 'undefined') lucide.createIcons({ root: box });
    }
    updateComposerButtons();
    renderNotifyButtons();
    renderPresence();
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', bindDom);
  else bindDom();

  // ---------- публичный API ----------
  window.BlockoChat = {
    init, send, sendSticker, react, onOpened, openChat, refreshTitle,
        toggleNotifications, toggleSound, closeNotifyBanner, toggleEmoji, cancelCompose,
        toggleAttach, toggleMenu, cancelRecord, sendRecord,
    toggleRecord: () => (REC.rec ? sendRecord() : startRecord()),
    scrollToBottom: () => { const box = $('chatMessages'); if (box) { box.scrollTop = box.scrollHeight; markRead(); } },
    _state: S,
  };

  // Совместимость со старыми вызовами из board.html
  window.initChatListener = init;
  window.sendChatMessage = send;
  window.sendChatSticker = sendSticker;
  window.toggleMessageLike = (id) => react(id, '❤️');
  window.handleChatAttachment = handleAttachment;
  window.confirmFileUpload = confirmFile;
  window.uploadImageToImgbb = uploadImage;
  window.downloadAndBurn = downloadAndBurn;
  window.toggleChatVoiceInput = toggleVoice;
})();
