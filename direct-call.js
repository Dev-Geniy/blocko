// =====================================================================
// Звонок 1 на 1 — напрямую между двумя браузерами (WebRTC), бесплатно и без лимита минут.
//
// Как это устроено:
//   1. Звонящий: сервер (directCall) проверяет, что звонить можно, заводит calls/{id} и шлёт
//      «звонит вам» пушем и в Telegram. Браузер пишет в calls/{id} своё описание соединения (offer).
//   2. Тот, кому звонят: на любой открытой странице Blocko (главная, проект, офис) появляется
//      карточка «звонит вам» с кнопками «Принять», «Отклонить», «Перезвоню через 5 минут» и
//      «Сейчас не могу, напишите». «Принять» пишет ответ (answer) и статус active.
//   Чем кончился звонок, пишется в личные сообщения этих двоих: «Пропущенный звонок» (с кнопкой
//   «Перезвонить»), «Перезвоню через 5 минут», «Звонок · 4 мин». «Перезвоню» ещё и напомнит
//   через 5 минут на любой открытой странице Blocko.
//   3. Адреса сети (ICE) оба пишут в calls/{id}/ice. Адреса STUN/TURN выдаёт сервер (callIce),
//      так соединение проходит и через строгие сети.
// Камера и показ экрана включаются уже в разговоре без пересогласования: видеоканал заведён
// сразу, дорожка подменяется (replaceTrack). Что включено у собеседника — по каналу данных «ctl».
// Страница подключает: firebase (app, auth, firestore), config.js, api.js, потом этот файл.
// =====================================================================
(function (global) {
  'use strict';

  const RING_MS = 30 * 1000; // звоним столько, потом «никто не ответил»
  const FRESH_MS = 35 * 1000; // входящий старше — уже не показываем
  const FINAL = ['declined', 'canceled', 'missed', 'ended'];
  const STUN = [{ urls: ['stun:stun.cloudflare.com:3478'] }];

  const ICON = {
    phone: '<path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z"/>',
    off: '<path d="M10.68 13.31a16 16 0 0 0 3.41 2.6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7 2 2 0 0 1 1.72 2v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.42 19.42 0 0 1-3.33-2.67m-2.67-3.34a19.79 19.79 0 0 1-3.07-8.63A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91"/><line x1="22" x2="2" y1="2" y2="22"/>',
    mic: '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" x2="12" y1="19" y2="22"/>',
    micOff: '<line x1="2" x2="22" y1="2" y2="22"/><path d="M18.89 13.23A7.12 7.12 0 0 0 19 12v-2"/><path d="M5 10v2a7 7 0 0 0 12 5"/><path d="M15 9.34V5a3 3 0 0 0-5.68-1.33"/><path d="M9 9v3a3 3 0 0 0 5.12 2.12"/><line x1="12" x2="12" y1="19" y2="22"/>',
    cam: '<path d="m16 13 5.223 3.482a.5.5 0 0 0 .777-.416V7.87a.5.5 0 0 0-.752-.432L16 10.5"/><rect x="2" y="6" width="14" height="12" rx="2"/>',
    screen: '<rect width="20" height="14" x="2" y="3" rx="2"/><line x1="8" x2="16" y1="21" y2="21"/><line x1="12" x2="12" y1="17" y2="21"/>',
    later: '<circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/>',
    msg: '<path d="M7.9 20A9 9 0 1 0 4 16.1L2 22Z"/>',
    big: '<path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/>',
  };
  const svg = (name, cls = 'w-5 h-5') => `<svg class="${cls}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[name]}</svg>`;
  const esc = (v) => String(v == null ? '' : v).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const $ = (id) => document.getElementById(id);
  const db = () => global.firebase.firestore();
  const myUid = () => { const u = global.firebase && global.firebase.auth().currentUser; return u ? u.uid : null; };
  const photoOf = (u) => { const url = (u && (u.customAvatar || u.avatar)) || ''; return /^https:\/\//.test(url) ? url : ''; };
  const avatar = (u, cls) => {
    const url = photoOf(u);
    if (url) return `<img src="${esc(url)}" referrerpolicy="no-referrer" alt="" class="${cls} rounded-full object-cover bg-gray-700">`;
    const letter = String((u && u.name) || '?').trim().charAt(0).toUpperCase() || '?';
    return `<span class="${cls} rounded-full bg-gradient-to-br from-blue-500 to-indigo-600 text-white font-semibold flex items-center justify-center">${esc(letter)}</span>`;
  };

  let C = null; // текущий звонок
  let incoming = null; // показанный входящий
  let unsubIncoming = null;
  let ringTimer = null;
  let actx = null;

  // ---------- звуки ----------
  function beep(freqs, dur) {
    try {
      actx = actx || new (global.AudioContext || global.webkitAudioContext)();
      if (actx.state === 'suspended') actx.resume().catch(() => {});
      const t0 = actx.currentTime;
      freqs.forEach((f, i) => {
        const o = actx.createOscillator();
        const g = actx.createGain();
        o.frequency.value = f;
        o.connect(g); g.connect(actx.destination);
        const s = t0 + i * 0.2;
        g.gain.setValueAtTime(0.0001, s);
        g.gain.exponentialRampToValueAtTime(0.12, s + 0.03);
        g.gain.exponentialRampToValueAtTime(0.0001, s + dur);
        o.start(s); o.stop(s + dur + 0.05);
      });
    } catch (e) { /* звук не обязателен */ }
  }
  function startRing(kind) {
    stopRing();
    const play = kind === 'in'
      ? () => { beep([660, 880], 0.35); try { navigator.vibrate && navigator.vibrate([250, 150, 250]); } catch (e) { /* ignore */ } }
      : () => beep([440], 0.9);
    play();
    ringTimer = setInterval(play, kind === 'in' ? 2000 : 3000);
  }
  function stopRing() { if (ringTimer) clearInterval(ringTimer); ringTimer = null; }

  // ---------- разметка ----------
  function ensureUi() {
    if ($('dcRoot')) return;
    const style = document.createElement('style');
    style.textContent = `
      #dcWin.dc-big { inset: 0 !important; width: auto !important; max-width: none !important; border-radius: 0 !important; display: flex; flex-direction: column; }
      #dcWin.dc-big .dc-stage { flex: 1 1 auto; aspect-ratio: auto; }
      #dcWin .dc-stage video { background: #000; }
      .dc-btn { width: 3rem; height: 3rem; border-radius: 9999px; display: inline-flex; align-items: center; justify-content: center; background: rgba(255,255,255,.12); color: #fff; transition: background .15s, transform .15s; }
      .dc-btn:hover { background: rgba(255,255,255,.2); }
      .dc-btn:active { transform: scale(.95); }
      .dc-btn[aria-pressed="true"] { background: #fff; color: #111827; }
      .dc-btn.dc-red { background: #dc2626; }
      .dc-btn.dc-red:hover { background: #b91c1c; }
      .dc-btn.dc-green { background: #10b981; }
      .dc-btn.dc-green:hover { background: #059669; }
      @keyframes dcPulse { 0%,100% { box-shadow: 0 0 0 0 rgba(16,185,129,.5); } 50% { box-shadow: 0 0 0 10px rgba(16,185,129,0); } }
      .dc-pulse { animation: dcPulse 1.6s ease-in-out infinite; }
      @media (prefers-reduced-motion: reduce) { .dc-pulse { animation: none; } }`;
    document.head.appendChild(style);
    const root = document.createElement('div');
    root.id = 'dcRoot';
    root.innerHTML = `
      <div id="dcIncoming" class="hidden fixed z-[2100] top-3 left-1/2 -translate-x-1/2 w-[min(94vw,400px)] rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl p-3 text-gray-900 dark:text-white" role="alertdialog" aria-labelledby="dcInName" aria-describedby="dcInNote">
        <div class="flex items-center gap-3">
          <span id="dcInAv"></span>
          <div class="flex-1 min-w-0">
            <p id="dcInName" class="font-semibold truncate"></p>
            <p id="dcInNote" class="text-xs text-gray-500 dark:text-gray-400">Звонит вам в Blocko</p>
          </div>
          <button type="button" data-dc="decline" class="dc-btn dc-red" title="Отклонить" aria-label="Отклонить">${svg('off')}</button>
          <button type="button" data-dc="accept" class="dc-btn dc-green dc-pulse" title="Принять" aria-label="Принять">${svg('phone')}</button>
        </div>
        <div class="mt-2.5 grid grid-cols-2 gap-2">
          <button type="button" data-dc="later" class="h-9 px-2 rounded-xl text-xs font-medium bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 inline-flex items-center justify-center gap-1.5">${svg('later', 'w-3.5 h-3.5 shrink-0')}<span class="truncate">Перезвоню через 5 минут</span></button>
          <button type="button" data-dc="text" class="h-9 px-2 rounded-xl text-xs font-medium bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 inline-flex items-center justify-center gap-1.5">${svg('msg', 'w-3.5 h-3.5 shrink-0')}<span class="truncate">Сейчас не могу, напишите</span></button>
        </div>
      </div>
      <div id="dcBack" class="hidden fixed z-[2090] top-3 left-1/2 -translate-x-1/2 w-[min(94vw,400px)] rounded-2xl bg-white dark:bg-gray-900 border border-gray-200 dark:border-gray-800 shadow-2xl p-3 flex items-center gap-3 text-gray-900 dark:text-white" role="alert">
        <span id="dcBackAv"></span>
        <div class="flex-1 min-w-0">
          <p id="dcBackName" class="font-semibold truncate"></p>
          <p class="text-xs text-gray-500 dark:text-gray-400">Вы обещали перезвонить</p>
        </div>
        <button type="button" data-dc="back-later" class="h-9 px-3 rounded-xl text-xs font-medium bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700">Позже</button>
        <button type="button" data-dc="back-call" class="h-9 px-3 rounded-xl text-xs font-semibold bg-emerald-500 hover:bg-emerald-600 text-white inline-flex items-center gap-1.5">${svg('phone', 'w-3.5 h-3.5')}Позвонить</button>
      </div>
      <div id="dcWin" class="hidden fixed z-[2050] left-3 right-3 bottom-3 sm:left-auto sm:w-[380px] rounded-2xl overflow-hidden bg-gray-950 text-white shadow-2xl border border-white/10" role="dialog" aria-label="Звонок">
        <div class="dc-stage relative aspect-[4/3] bg-gray-900">
          <video id="dcRemote" autoplay playsinline muted class="hidden absolute inset-0 w-full h-full object-contain"></video>
          <audio id="dcAudio" autoplay></audio>
          <div id="dcFace" class="absolute inset-0 flex flex-col items-center justify-center gap-2 p-4 text-center">
            <span id="dcAv"></span>
            <p id="dcName" class="mt-1 font-semibold text-lg truncate max-w-full"></p>
            <p id="dcState" class="text-sm text-gray-400" aria-live="polite"></p>
          </div>
          <video id="dcLocal" autoplay playsinline muted class="hidden absolute right-2 bottom-2 w-28 aspect-[4/3] rounded-xl object-cover border border-white/20 bg-black"></video>
          <span id="dcTimer" class="hidden absolute left-3 top-3 text-xs font-medium bg-black/50 rounded-full px-2 py-0.5 tabular-nums"></span>
          <button type="button" data-dc="big" class="absolute right-2 top-2 w-9 h-9 rounded-xl bg-black/40 hover:bg-black/60 flex items-center justify-center" title="Во весь экран" aria-label="Во весь экран">${svg('big', 'w-4 h-4')}</button>
        </div>
        <div class="flex items-center justify-center gap-3 p-3">
          <button type="button" data-dc="mic" class="dc-btn" aria-pressed="false" title="Выключить микрофон" aria-label="Выключить микрофон">${svg('mic')}</button>
          <button type="button" data-dc="cam" class="dc-btn" aria-pressed="false" title="Включить камеру" aria-label="Включить камеру">${svg('cam')}</button>
          <button type="button" data-dc="screen" class="dc-btn" aria-pressed="false" title="Показать экран" aria-label="Показать экран">${svg('screen')}</button>
          <button type="button" data-dc="hangup" class="dc-btn dc-red" title="Завершить" aria-label="Завершить">${svg('off')}</button>
        </div>
      </div>
      <div id="dcToast" class="hidden fixed z-[2110] left-1/2 -translate-x-1/2 bottom-24 max-w-[92vw] rounded-xl bg-gray-900 text-white text-sm px-4 py-2.5 shadow-xl" role="status"></div>`;
    document.body.appendChild(root);
    if (!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia)) root.querySelector('[data-dc="screen"]').classList.add('hidden');
    root.addEventListener('click', (e) => {
      const b = e.target.closest('[data-dc]');
      if (!b) return;
      const a = b.dataset.dc;
      if (a === 'accept' && incoming) accept(incoming);
      if (a === 'decline' && incoming) decline(incoming);
      if ((a === 'later' || a === 'text') && incoming) replyLater(incoming, a);
      if (a === 'back-call') callBackNow();
      if (a === 'back-later') snoozeBack();
      if (a === 'hangup') hangup();
      if (a === 'mic') toggleMic();
      if (a === 'cam') toggleCam();
      if (a === 'screen') toggleScreen();
      if (a === 'big') $('dcWin').classList.toggle('dc-big');
    });
  }

  let toastTimer = null;
  function toast(text) {
    ensureUi();
    const el = $('dcToast');
    el.textContent = text;
    el.classList.remove('hidden');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => el.classList.add('hidden'), 3500);
  }

  function state(text) { const el = $('dcState'); if (el) el.textContent = text || ''; }

  function showWin(person, text) {
    ensureUi();
    $('dcAv').innerHTML = avatar(person, 'w-20 h-20 text-2xl');
    $('dcName').textContent = person.name || 'Коллега';
    state(text);
    $('dcTimer').classList.add('hidden');
    $('dcWin').classList.remove('hidden', 'dc-big');
    document.querySelectorAll('#dcWin [data-dc]').forEach((b) => { b.disabled = false; });
    paintButtons();
  }

  function paintButtons() {
    if (!C) return;
    const set = (a, on, title) => {
      const b = document.querySelector(`#dcWin [data-dc="${a}"]`);
      if (!b) return;
      b.setAttribute('aria-pressed', on ? 'true' : 'false');
      b.title = title; b.setAttribute('aria-label', title);
    };
    const micOn = !!(C.local && C.local.getAudioTracks().some((t) => t.enabled));
    const micBtn = document.querySelector('#dcWin [data-dc="mic"]');
    if (micBtn) micBtn.innerHTML = svg(micOn ? 'mic' : 'micOff');
    set('mic', !micOn, micOn ? 'Выключить микрофон' : 'Включить микрофон');
    set('cam', !!C.camTrack, C.camTrack ? 'Выключить камеру' : 'Включить камеру');
    set('screen', !!C.scrTrack, C.scrTrack ? 'Перестать показывать экран' : 'Показать экран');
    const local = $('dcLocal');
    const shown = C.scrTrack || C.camTrack;
    if (shown) { local.srcObject = new MediaStream([shown]); local.classList.remove('hidden'); } else { local.srcObject = null; local.classList.add('hidden'); }
  }

  function paintRemote() {
    if (!C) return;
    const video = !!(C.peer.cam || C.peer.scr);
    $('dcRemote').classList.toggle('hidden', !video);
    $('dcFace').classList.toggle('hidden', video);
    if (C.peer.mic === false && !video) state('Микрофон у собеседника выключен');
  }

  // ---------- соединение ----------
  const ref = () => db().collection('calls').doc(C.id);
  const candJson = (c) => ({ candidate: c.candidate, sdpMid: c.sdpMid == null ? null : c.sdpMid, sdpMLineIndex: c.sdpMLineIndex == null ? null : c.sdpMLineIndex });

  async function iceServers() {
    try {
      const r = await global.BlockoAPI.call('callIce', {});
      return (r && Array.isArray(r.iceServers) && r.iceServers.length) ? r.iceServers : STUN;
    } catch (e) { return STUN; }
  }

  function getMic() {
    return navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true }, video: false });
  }

  async function setupPc(caller) {
    const pc = new RTCPeerConnection({ iceServers: await iceServers() });
    C.pc = pc;
    C.local.getAudioTracks().forEach((t) => pc.addTrack(t, C.local));
    if (caller) C.videoTx = pc.addTransceiver('video', { direction: 'sendrecv' });
    C.remote = new MediaStream();
    pc.ontrack = (e) => {
      if (!C) return;
      C.remote.addTrack(e.track);
      $('dcAudio').srcObject = C.remote;
      $('dcRemote').srcObject = C.remote;
      const play = (el) => { const p = el.play && el.play(); if (p && p.catch) p.catch(() => {}); };
      play($('dcAudio')); play($('dcRemote'));
    };
    pc.onicecandidate = (e) => {
      if (!e.candidate || !C || !C.id) return;
      ref().collection('ice').add({ by: myUid(), c: candJson(e.candidate), at: Date.now() }).catch(() => {});
    };
    pc.onconnectionstatechange = () => {
      if (!C || C.pc !== pc) return;
      const s = pc.connectionState;
      if (s === 'connected') {
        stopRing();
        if (!C.startedAt) { C.startedAt = Date.now(); C.tick = setInterval(paintTimer, 1000); paintTimer(); }
        state('');
        paintRemote();
      } else if (s === 'disconnected') {
        state('Связь прерывается…');
        $('dcFace').classList.remove('hidden');
      } else if (s === 'failed') {
        hangup('Не удалось соединиться. Попробуйте позвонить ещё раз.');
      }
    };
  }

  function paintTimer() {
    if (!C || !C.startedAt) return;
    const s = Math.floor((Date.now() - C.startedAt) / 1000);
    const el = $('dcTimer');
    el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
    el.classList.remove('hidden');
  }

  function bindChannel(ch) {
    C.dc = ch;
    ch.onopen = () => sendState();
    ch.onmessage = (e) => {
      if (!C) return;
      try { const m = JSON.parse(e.data); C.peer = { mic: m.mic !== false, cam: !!m.cam, scr: !!m.scr }; } catch (err) { return; }
      paintRemote();
    };
  }
  function sendState() {
    if (!C || !C.dc || C.dc.readyState !== 'open') return;
    const mic = !!(C.local && C.local.getAudioTracks().some((t) => t.enabled));
    try { C.dc.send(JSON.stringify({ mic, cam: !!C.camTrack, scr: !!C.scrTrack })); } catch (e) { /* канал закрылся */ }
  }

  function addIce(c) {
    if (!C || !C.pc || !c) return;
    if (!C.remoteSet) { C.pendingIce.push(c); return; }
    C.pc.addIceCandidate(c).catch(() => {});
  }
  function flushIce() { const list = C ? C.pendingIce.splice(0) : []; list.forEach(addIce); }

  function watch() {
    const cur = C;
    cur.unsubDoc = ref().onSnapshot((snap) => {
      if (C !== cur) return;
      const d = snap.data();
      if (!d) return;
      C.status = d.status;
      if (C.caller && d.answer && !C.remoteSet && C.pc) {
        C.remoteSet = true;
        stopRing();
        state('Соединяю…');
        C.pc.setRemoteDescription(d.answer).then(flushIce).catch(() => hangup('Не удалось соединиться.'));
      }
      if (FINAL.includes(d.status)) finish(endText(d));
    }, () => {});
    cur.unsubIce = ref().collection('ice').onSnapshot((snap) => {
      if (C !== cur) return;
      snap.docChanges().forEach((ch) => {
        if (ch.type !== 'added') return;
        const x = ch.doc.data();
        if (x && x.by !== myUid()) addIce(x.c);
      });
    }, () => {});
  }

  function endText(d) {
    const mine = d.endedBy === myUid();
    const who = (d.users && d.users[d.to] && d.users[d.to].name) || 'Собеседник';
    if (d.status === 'declined' && !mine && d.reply === 'later') return `${who} перезвонит через 5 минут`;
    if (d.status === 'declined' && !mine && d.reply === 'text') return `${who} сейчас не может говорить и просит написать`;
    if (d.status === 'declined') return mine ? 'Вы отклонили звонок' : (d.busy ? 'Собеседник уже разговаривает' : 'Собеседник не может ответить');
    if (d.status === 'missed') return C && C.caller ? 'Никто не ответил' : 'Пропущенный звонок';
    if (d.status === 'canceled') return 'Звонок отменён';
    return 'Звонок завершён';
  }

  function newSession(caller, person) {
    return { caller, person, id: null, pc: null, local: null, remote: null, videoTx: null, camTrack: null, scrTrack: null, dc: null, peer: { mic: true, cam: false, scr: false }, pendingIce: [], remoteSet: false, status: 'ringing', startedAt: 0, tick: null, ringOut: null, unsubDoc: null, unsubIce: null };
  }

  // Закрыть звонок у себя (без записи в базу) и показать, чем кончилось
  function finish(text) {
    const cur = C;
    if (!cur) return;
    C = null;
    stopRing();
    clearTimeout(cur.ringOut);
    clearInterval(cur.tick);
    if (cur.unsubDoc) cur.unsubDoc();
    if (cur.unsubIce) cur.unsubIce();
    [cur.camTrack, cur.scrTrack].forEach((t) => { if (t) t.stop(); });
    if (cur.local) cur.local.getTracks().forEach((t) => t.stop());
    try { if (cur.pc) cur.pc.close(); } catch (e) { /* ignore */ }
    $('dcAudio').srcObject = null;
    $('dcRemote').srcObject = null;
    $('dcLocal').srcObject = null;
    $('dcRemote').classList.add('hidden');
    $('dcLocal').classList.add('hidden');
    $('dcFace').classList.remove('hidden');
    $('dcTimer').classList.add('hidden');
    state(text || 'Звонок завершён');
    document.querySelectorAll('#dcWin [data-dc]:not([data-dc="big"])').forEach((b) => { b.disabled = true; });
    setTimeout(() => {
      if (C) return; // уже новый звонок
      $('dcWin').classList.add('hidden');
      $('dcWin').classList.remove('dc-big');
      document.querySelectorAll('#dcWin [data-dc]').forEach((b) => { b.disabled = false; });
    }, 2200);
  }

  function writeEnd(id, status) {
    if (!id) return Promise.resolve();
    return db().collection('calls').doc(id).update({ status, endedAt: Date.now(), endedBy: myUid() }).catch(() => {});
  }

  // Положить трубку: записать итог и закрыть
  function hangup(text) {
    if (!C) return;
    const cur = C;
    const status = cur.status === 'active' ? 'ended' : (cur.caller ? 'canceled' : 'declined');
    writeEnd(cur.id, status);
    if (status === 'ended' && cur.startedAt) logCall(cur.id, 'ended', { sec: Math.round((Date.now() - cur.startedAt) / 1000) });
    else if (status === 'canceled' && cur.ringFrom && Date.now() - cur.ringFrom > 3000) logCall(cur.id, 'missed');
    finish(typeof text === 'string' ? text : 'Звонок завершён');
  }

  // ---------- позвонить ----------
  const dndText = (p) => `У ${p.name && p.name !== 'Коллега' ? p.name : 'коллеги'} сейчас «Не беспокоить». Звонок не прозвонит и сохранится в пропущенных.`;
  async function call(to, info = {}) {
    if (!myUid()) { toast('Войдите в Blocko, чтобы звонить.'); return; }
    if (C) { toast('Вы уже разговариваете.'); return; }
    if (!global.RTCPeerConnection || !(navigator.mediaDevices && navigator.mediaDevices.getUserMedia)) { toast('Этот браузер не умеет звонить. Откройте Blocko в Chrome, Safari или Edge.'); return; }
    if (!global.BlockoAPI) { toast('Звонки на этой странице недоступны.'); return; }
    const person = { uid: to, name: info.name || 'Коллега', avatar: info.avatar || null, customAvatar: info.customAvatar || null };
    const BS = global.BlockoStatus;
    if (BS && BS.isDnd(BS.get(to), Date.now()) && !global.confirm(`${dndText(person)}\n\nВсё равно позвонить?`)) return;
    const cur = newSession(true, person);
    C = cur;
    showWin(person, 'Включаю микрофон…');
    try { cur.local = await getMic(); } catch (e) { finish('Нет доступа к микрофону. Разрешите его в настройках браузера.'); return; }
    if (C !== cur) { cur.local.getTracks().forEach((t) => t.stop()); return; }
    paintButtons();
    state('Звоню…');
    let r;
    try {
      r = await global.BlockoAPI.call('directCall', { op: 'start', to, boardId: info.boardId || null });
    } catch (e) {
      finish(global.BlockoAPI.errorMessage ? global.BlockoAPI.errorMessage(e) : 'Не удалось позвонить.');
      return;
    }
    if (r && r.dnd) {
      // У человека «Не беспокоить»: сервер не звонил, звонок уже записан пропущенным
      logCall(r.callId, 'missed');
      finish(dndText(person));
      return;
    }
    if (C !== cur) { writeEnd(r && r.callId, 'canceled'); return; }
    cur.id = r.callId;
    try {
      await setupPc(true);
      bindChannel(cur.pc.createDataChannel('ctl'));
      const offer = await cur.pc.createOffer();
      await cur.pc.setLocalDescription(offer);
      if (C !== cur) return;
      await ref().update({ offer: { type: offer.type, sdp: offer.sdp } });
    } catch (e) {
      if (C === cur) hangup('Не удалось начать звонок.');
      return;
    }
    if (C !== cur) return;
    watch();
    startRing('out');
    cur.ringFrom = Date.now();
    cur.ringOut = setTimeout(() => {
      if (C === cur && cur.status === 'ringing') { writeEnd(cur.id, 'missed'); logCall(cur.id, 'missed'); finish('Никто не ответил'); }
    }, RING_MS);
  }

  // ---------- входящий ----------
  function showIncoming(c) {
    ensureUi();
    incoming = c;
    const person = (c.users && c.users[c.from]) || { name: 'Коллега' };
    $('dcInAv').innerHTML = avatar(person, 'w-12 h-12 text-lg');
    $('dcInName').textContent = person.name || 'Коллега';
    $('dcIncoming').classList.remove('hidden');
    startRing('in');
    clearTimeout(showIncoming.t);
    showIncoming.t = setTimeout(() => { if (incoming && incoming.id === c.id) hideIncoming(); }, Math.max(1000, FRESH_MS - (Date.now() - Number(c.at || 0))));
  }
  function hideIncoming() {
    incoming = null;
    if (!C) stopRing();
    const el = $('dcIncoming');
    if (el) el.classList.add('hidden');
  }

  function decline(c) {
    hideIncoming();
    writeEnd(c.id, 'declined');
  }

  // «Перезвоню через 5 минут» / «Сейчас не могу, напишите»: отклоняем с ответом, пишем его в личку
  function replyLater(c, kind) {
    hideIncoming();
    db().collection('calls').doc(c.id).update({ status: 'declined', reply: kind, endedAt: Date.now(), endedBy: myUid() }).catch(() => {});
    logCall(c.id, kind, { doc: c });
    if (kind === 'later') {
      const p = (c.users && c.users[c.from]) || {};
      addBack({ uid: c.from, name: p.name || 'Коллега', avatar: p.avatar || null, customAvatar: p.customAvatar || null, boardId: c.board || null, at: Date.now() + BACK_MS });
      toast(`Напомню перезвонить через 5 минут`);
    } else {
      toast('Отправили: «Сейчас не могу говорить, напишите»');
    }
  }

  // ---------- запись о звонке в личных сообщениях ----------
  const LOG_TEXT = {
    missed: 'Пропущенный звонок',
    later: 'Перезвоню через 5 минут',
    text: 'Сейчас не могу говорить, напишите',
  };
  function durText(sec) {
    const m = Math.floor(sec / 60), s = sec % 60;
    if (m >= 60) { const h = Math.floor(m / 60); return `${h} ч ${m % 60} мин`; }
    return m ? `${m} мин` : `${s} сек`;
  }
  const pubOf = (u) => ({ name: (u && u.name) || 'Участник', avatar: (u && u.avatar) || null, customAvatar: (u && u.customAvatar) || null });
  /** Пишет в личку двоих строку о звонке. Автор — я; doc — данные звонка, если они уже есть */
  async function logCall(id, kind, opts = {}) {
    const me = myUid();
    if (!id || !me || !global.firebase.firestore.FieldValue) return;
    try {
      const d = opts.doc || (await db().collection('calls').doc(id).get()).data();
      if (!d || !d.from || !d.to) return;
      const other = d.from === me ? d.to : d.from;
      const users = d.users || {};
      const sec = Math.max(0, Number(opts.sec) || 0);
      if (kind === 'ended' && sec < 5) return; // сорвался сразу — не засоряем переписку
      const text = kind === 'ended' ? `Звонок · ${durText(sec)}` : LOG_TEXT[kind];
      if (!text) return;
      const FV = global.firebase.firestore.FieldValue;
      const members = [me, other].sort();
      const tRef = db().collection('dms').doc(members.join('_'));
      const batch = db().batch();
      const loud = kind !== 'ended';
      const thread = {
        members,
        users: { [me]: pubOf(users[me]), [other]: pubOf(users[other]) },
        lastMessage: { text, from: me, at: Date.now() },
        updatedAt: FV.serverTimestamp(),
      };
      if (loud) thread.unread = { [other]: FV.increment(1) };
      batch.set(tRef, thread, { merge: true });
      const call = { kind, id, video: false };
      if (kind === 'ended') call.sec = sec;
      batch.set(tRef.collection('messages').doc(`call_${id}_${kind}`), {
        text, call, user: { id: me, ...pubOf(users[me]) }, clientTs: Date.now(), timestamp: FV.serverTimestamp(),
      });
      await batch.commit();
    } catch (e) { /* переписка заблокирована или правила ещё не обновились — звонок важнее */ }
  }

  // ---------- «Перезвоню через 5 минут»: напоминание на любой открытой странице ----------
  const BACK_KEY = 'blocko_call_backs';
  const BACK_MS = 5 * 60 * 1000;
  let backShown = null;
  function readBacks() {
    try { const v = JSON.parse(localStorage.getItem(BACK_KEY) || '[]'); return Array.isArray(v) ? v.filter((x) => x && typeof x.uid === 'string' && Number(x.at)) : []; } catch (e) { return []; }
  }
  function writeBacks(list) { try { localStorage.setItem(BACK_KEY, JSON.stringify(list.slice(-10))); } catch (e) { /* ignore */ } }
  function addBack(b) { writeBacks(readBacks().filter((x) => x.uid !== b.uid).concat([b])); }
  function dropBack(uid) { writeBacks(readBacks().filter((x) => x.uid !== uid)); }
  function checkBacks() {
    if (C || incoming) return;
    const now = Date.now();
    const list = readBacks().filter((x) => now - Number(x.at) < 60 * 60 * 1000); // старше часа — забываем
    const due = list.find((x) => Number(x.at) <= now);
    const el = $('dcBack');
    if (!due) { if (el && backShown) { el.classList.add('hidden'); backShown = null; } return; }
    if (backShown && backShown.uid === due.uid) return;
    ensureUi();
    backShown = due;
    $('dcBackAv').innerHTML = avatar(due, 'w-11 h-11 text-base');
    $('dcBackName').textContent = `Перезвонить: ${due.name || 'Коллега'}`;
    $('dcBack').classList.remove('hidden');
    beep([660, 880], 0.18);
  }
  function callBackNow() {
    const b = backShown;
    $('dcBack').classList.add('hidden');
    backShown = null;
    if (!b) return;
    dropBack(b.uid);
    call(b.uid, { name: b.name, avatar: b.avatar, customAvatar: b.customAvatar, boardId: b.boardId });
  }
  function snoozeBack() {
    const b = backShown;
    $('dcBack').classList.add('hidden');
    backShown = null;
    if (b) addBack({ ...b, at: Date.now() + BACK_MS });
  }

  async function accept(c) {
    hideIncoming();
    if (C) return;
    const person = { uid: c.from, ...((c.users && c.users[c.from]) || { name: 'Коллега' }) };
    const cur = newSession(false, person);
    cur.id = c.id;
    C = cur;
    showWin(person, 'Соединяю…');
    try { cur.local = await getMic(); } catch (e) { writeEnd(c.id, 'declined'); finish('Нет доступа к микрофону. Разрешите его в настройках браузера.'); return; }
    if (C !== cur) { cur.local.getTracks().forEach((t) => t.stop()); return; }
    paintButtons();
    try {
      await setupPc(false);
      cur.pc.ondatachannel = (e) => { if (C === cur) bindChannel(e.channel); };
      let d = (await ref().get()).data();
      if (!d || d.status !== 'ringing') { finish('Звонок уже закончился'); return; }
      if (!d.offer) d = await waitOffer(cur);
      if (C !== cur || !d || !d.offer) { if (C === cur) hangup('Не удалось соединиться.'); return; }
      await cur.pc.setRemoteDescription(d.offer);
      cur.remoteSet = true;
      cur.videoTx = cur.pc.getTransceivers().find((t) => t.receiver && t.receiver.track && t.receiver.track.kind === 'video') || null;
      if (cur.videoTx) cur.videoTx.direction = 'sendrecv';
      const answer = await cur.pc.createAnswer();
      await cur.pc.setLocalDescription(answer);
      await ref().update({ answer: { type: answer.type, sdp: answer.sdp }, status: 'active', acceptedAt: Date.now() });
      cur.status = 'active';
    } catch (e) {
      if (C === cur) hangup('Не удалось соединиться.');
      return;
    }
    if (C !== cur) return;
    watch();
    flushIce();
  }

  // Описание соединения звонящий пишет сразу после звонка; ждём его до 10 секунд
  function waitOffer(cur) {
    return new Promise((resolve) => {
      let un = null;
      const t = setTimeout(() => { if (un) un(); resolve(null); }, 10000);
      un = ref().onSnapshot((snap) => {
        const d = snap.data();
        if (C !== cur || !d || d.offer || FINAL.includes(d.status)) { clearTimeout(t); un(); resolve(d && d.offer ? d : null); }
      }, () => { clearTimeout(t); resolve(null); });
    });
  }

  function listen(uid) {
    if (unsubIncoming) unsubIncoming();
    unsubIncoming = db().collection('calls').where('to', '==', uid).where('status', '==', 'ringing').onSnapshot((snap) => {
      const now = Date.now();
      const list = snap.docs.map((d) => ({ id: d.id, ...d.data() }))
        .filter((c) => now - Number(c.at || 0) < FRESH_MS)
        .sort((a, b) => Number(b.at) - Number(a.at));
      // Уже разговариваю — остальным «занято»
      if (C) {
        list.filter((c) => c.id !== C.id).forEach((c) => db().collection('calls').doc(c.id)
          .update({ status: 'declined', busy: true, endedAt: Date.now(), endedBy: uid }).catch(() => {}));
        return;
      }
      const top = list[0];
      if (!top) { if (incoming) hideIncoming(); return; }
      // Только что включили «Не беспокоить»: звонок не показываем, он станет пропущенным сам
      if (global.BlockoStatus && global.BlockoStatus.quiet()) { if (incoming) hideIncoming(); return; }
      if (!incoming || incoming.id !== top.id) showIncoming(top);
    }, () => { /* правила ещё не обновились — звонки просто не приходят */ });
  }

  // Открыли страницу по уведомлению о звонке, а он уже закончился — сказать об этом
  function checkLinkedCall(uid) {
    let id = null;
    try { id = new URLSearchParams(global.location.search).get('dcall'); } catch (e) { return; }
    if (!id || !/^[A-Za-z0-9_-]{1,128}$/.test(id)) return;
    try {
      const u = new URL(global.location.href);
      u.searchParams.delete('dcall');
      global.history.replaceState(global.history.state, '', u.pathname + (u.search || '') + u.hash);
    } catch (e) { /* ignore */ }
    db().collection('calls').doc(id).get().then((snap) => {
      const d = snap.data();
      if (!d || d.to !== uid || d.status === 'ringing') return;
      const who = (d.users && d.users[d.from] && d.users[d.from].name) || 'Коллега';
      if (d.status !== 'active') toast(`Пропущенный звонок: ${who}`);
    }).catch(() => {});
  }

  // ---------- кнопки в разговоре ----------
  function toggleMic() {
    if (!C || !C.local) return;
    const t = C.local.getAudioTracks()[0];
    if (!t) return;
    t.enabled = !t.enabled;
    paintButtons();
    sendState();
  }

  async function toggleCam() {
    if (!C || !C.videoTx) return;
    const cur = C;
    if (cur.camTrack) {
      cur.camTrack.stop();
      cur.camTrack = null;
      if (!cur.scrTrack) await cur.videoTx.sender.replaceTrack(null).catch(() => {});
    } else {
      let track = null;
      try {
        const s = await navigator.mediaDevices.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 480 }, facingMode: 'user' } });
        track = s.getVideoTracks()[0];
      } catch (e) { toast('Нет доступа к камере. Разрешите её в настройках браузера.'); return; }
      if (C !== cur) { track.stop(); return; }
      cur.camTrack = track;
      if (!cur.scrTrack) await cur.videoTx.sender.replaceTrack(track).catch(() => {});
    }
    paintButtons();
    sendState();
  }

  async function toggleScreen() {
    if (!C || !C.videoTx) return;
    const cur = C;
    if (cur.scrTrack) { stopScreen(cur); return; }
    let track = null;
    try {
      const s = await navigator.mediaDevices.getDisplayMedia({ video: true, audio: false });
      track = s.getVideoTracks()[0];
    } catch (e) { return; } // передумали
    if (C !== cur) { track.stop(); return; }
    cur.scrTrack = track;
    track.onended = () => { if (C === cur && cur.scrTrack === track) stopScreen(cur); };
    await cur.videoTx.sender.replaceTrack(track).catch(() => {});
    paintButtons();
    sendState();
  }
  function stopScreen(cur) {
    if (!cur.scrTrack) return;
    cur.scrTrack.stop();
    cur.scrTrack = null;
    if (cur.videoTx) cur.videoTx.sender.replaceTrack(cur.camTrack || null).catch(() => {});
    paintButtons();
    sendState();
  }

  // Закрыли вкладку посреди звонка — положить трубку
  global.addEventListener('pagehide', () => { if (C) hangup(); });

  function start() {
    if (!global.firebase || !global.firebase.auth || !global.firebase.firestore) return;
    let checked = false;
    global.firebase.auth().onAuthStateChanged((u) => {
      if (!u) { if (unsubIncoming) unsubIncoming(); unsubIncoming = null; return; }
      listen(u.uid);
      if (!checked) { checked = true; checkLinkedCall(u.uid); setInterval(checkBacks, 15000); setTimeout(checkBacks, 1500); }
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start); else start();

  global.BlockoDirectCall = {
    call,
    busy: () => !!C,
    supported: () => !!(global.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia),
  };
})(window);
