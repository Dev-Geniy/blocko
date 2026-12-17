// =====================================================================
// Blocko Office — разговор, когда рядом (этап 6).
//
// Подошёл к коллеге и слышишь его, отошёл — голос тихо затухает.
// - Громкость зависит от расстояния: до 2,5 м — полностью, к 12 м — тишина.
// - Переговорная и зал презентаций: внутри слышно всех в комнате, через стекло — тихо.
// - Кабинет руководителя закрыт: снаружи его не слышно, изнутри — не слышно зал.
// - Разные этажи друг друга не слышат.
// - Микрофон: выключен / включён / «говорю, пока держу клавишу V».
//   В «Не беспокоить» и во время звонка 1 на 1 вас не слышно и вы не слышите.
// - Голос идёт через Cloudflare Realtime (как созвон проекта), только звук: минуты видео не тратятся.
//
// Чистая часть (тесты): falloff, gain, roomAt, pickSpeakers.
// В браузере: BlockoVoice.create({...}) — соединение, микрофон и громкость каждого.
// =====================================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockoVoice = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  const FULL = 5; // ближе — слышно полностью
  const HEAR = 24; // дальше — не слышно (в общем пространстве)
  const GLASS = 0.2; // стекло переговорной и зала
  const MAX_PULL = 12; // слушаем не больше 12 самых громких
  const ROOMS = ['meeting', 'hall', 'cabinet'];

  /** Затухание по расстоянию: 1 рядом, плавно к 0 на HEAR метрах */
  function falloff(d) {
    if (!(d >= 0)) return 0;
    if (d <= FULL) return 1;
    if (d >= HEAR) return 0;
    const t = (d - FULL) / (HEAR - FULL);
    return 1 - t * t * (3 - 2 * t); // плавно: долго почти полностью, у края — тише
  }

  /**
   * Громкость голоса B для слушателя A.
   * { d, levelA, levelB, roomA, roomB } — расстояние в метрах, этажи, комнаты (или null — открытое пространство)
   */
  function gain({ d, levelA = 0, levelB = 0, roomA = null, roomB = null }) {
    if (levelA !== levelB) return 0;
    if (roomA === roomB) return roomA ? 1 : falloff(d); // в одной комнате слышно всех
    const cab = (r) => typeof r === 'string' && r.startsWith('cabinet');
    if (cab(roomA) || cab(roomB)) return 0; // дверь кабинета закрыта
    return falloff(d) * GLASS;
  }

  /** В какой комнате точка (координаты относительно центра этажа); plan — officePlan */
  function roomAt(plan, x, z) {
    if (!plan) return null;
    // свои кабинеты: 'cabinet' — руководителя, 'cabinet3' — кабинет номер 3
    const cabs = plan.cabins || [];
    for (let i = 0; i < cabs.length; i++) {
      const r = cabs[i].rect;
      if (x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2) return i === 0 ? 'cabinet' : `cabinet${i}`;
    }
    for (const k of ROOMS) {
      const r = plan[k];
      if (r && x >= r.x1 && x <= r.x2 && z >= r.z1 && z <= r.z2) return k;
    }
    return null;
  }

  /** Кого слушать: [{ uid, gain }] → самые громкие (gain > 0.01), не больше max */
  function pickSpeakers(list, max = MAX_PULL) {
    return (list || []).filter((p) => p && p.gain > 0.01).sort((a, b) => b.gain - a.gain).slice(0, max);
  }

  const api = { FULL, HEAR, GLASS, MAX_PULL, falloff, gain, roomAt, pickSpeakers };
  if (typeof document === 'undefined') return api;

  // =================== дальше — только в браузере ===================
  const DROP_MS = 4000; // отошёл: перестаём забирать звук через 4 с (вдруг вернётся)
  const RETRY_MS = 2500; // сервер не нашёл дорожку (человек ещё подключается) — повторим
  const TRACK_WAIT = 8000; // забрали, а звук не пришёл — забираем заново
  const STALL_MS = 6000; // соединение «прервано» дольше — открываем заново

  // iPhone и iPad не дают менять громкость <audio> из страницы: громкость по расстоянию там — «слышно / не слышно»
  let fixedVolume = null;
  function volumeFixed() {
    if (fixedVolume !== null) return fixedVolume;
    try { const a = document.createElement('audio'); a.volume = 0.5; fixedVolume = a.volume !== 0.5; } catch (e) { fixedVolume = false; }
    return fixedVolume;
  }

  /**
   * opts: { scope, uid, announce({ sid, mic }), onState(state), onError(text) }
   * state: { mode: 'off'|'on'|'ptt', talking, muted, listening, blocked, net }
   *   blocked — браузер не дал играть звук коллег (нужно нажать на страницу)
   *   net — соединение со звуком: '' (ещё нет) | 'ok' | 'bad'
   */
  function create(opts) {
    const Engine = window.BlockoCallEngine;
    const peers = new Map(); // uid → { sid, mic, gain, heardAt, audio, pulled, pulledAt, retryAt, track, blocked, bytes, flowAt }
    let sfu = null, opening = null, closed = false;
    let mode = 'off', held = false, quiet = false;
    let mic = null; // MediaStreamTrack
    let published = false; // микрофон уже на сервере: только тогда говорим другим «слушайте меня»
    let lastAnnounce = '';
    let net = '', stallAt = 0;
    const waits = new Map(); // «sid/trackName» → (track) => …: дорожки показа, которые мы забрали
    let failUntil = 0, lastErr = ''; // не подключилось — пробуем снова не раньше чем через 30 с
    const box = document.createElement('div');
    box.hidden = true;
    document.body.appendChild(box);

    const supported = () => !!(Engine && window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    const talking = () => !quiet && (mode === 'on' || (mode === 'ptt' && held));
    const blocked = () => [...peers.values()].some((p) => p.audio && p.blocked);
    const state = () => ({ mode, talking: talking(), muted: quiet, listening: [...peers.values()].filter((p) => p.audio && p.gain > 0.01).length, blocked: blocked(), net });
    let lastEmit = '';
    const emit = (force) => {
      const st = state();
      const key = JSON.stringify(st);
      if (!force && key === lastEmit) return;
      lastEmit = key;
      try { opts.onState && opts.onState(st); } catch (e) { /* ignore */ }
    };

    function announce() {
      const msg = { sid: sfu && sfu.sid ? sfu.sid : null, mic: !quiet && mode !== 'off' && !!mic && published };
      const key = JSON.stringify(msg);
      if (key === lastAnnounce) return;
      lastAnnounce = key;
      opts.announce(msg);
    }

    function playAudio(p) {
      if (!p.audio) return;
      const r = p.audio.play();
      if (r && r.then) r.then(() => { if (p.blocked) { p.blocked = false; emit(); } }).catch((e) => { if (e && e.name === 'NotAllowedError') { p.blocked = true; emit(); } });
    }
    function applyGain(p) {
      if (!p.audio) return;
      const g = Math.min(1, Math.max(0, p.gain || 0));
      if (volumeFixed()) p.audio.muted = quiet || g < 0.12;
      else { p.audio.volume = g; p.audio.muted = quiet; }
    }

    async function session() {
      if (sfu) return sfu;
      if (!opening && Date.now() < failUntil) return null;
      if (!opening) {
        const s = new Engine.SfuSession(opts.scope, opts.uid, {
          onRemoteTrack: (r) => {
            // экран или камера коллеги (показ в переговорной) — тому, кто ждёт эту дорожку
            if (!/-mic$/.test(r.trackName)) {
              const w = waits.get(`${r.sessionId}/${r.trackName}`);
              if (w) w(r.track);
              return;
            }
            for (const [, p] of peers) {
              if (p.sid !== r.sessionId) continue;
              if (!p.audio) {
                p.audio = document.createElement('audio');
                p.audio.autoplay = true;
                p.audio.setAttribute('playsinline', '');
                box.appendChild(p.audio);
              }
              p.track = r.track;
              p.audio.srcObject = new MediaStream([r.track]);
              applyGain(p);
              playAudio(p);
            }
            emit();
          },
          // описание соединения разошлось с сервером: открываем соединение заново (голос, показ, камера вернутся сами)
          onBroken: () => { if (s === sfu) setTimeout(() => { if (s === sfu && !closed) reset(); }, 0); },
          onState: (st) => {
            if (s !== sfu) return;
            if (st === 'connected') { net = 'ok'; stallAt = 0; }
            if (st === 'disconnected') stallAt = stallAt || Date.now();
            if (st === 'failed') { net = 'bad'; reset(); }
            emit();
          },
        });
        opening = s.open().then(() => { if (closed) { s.close(); return null; } sfu = s; announce(); return s; })
          .catch((e) => {
            opening = null;
            failUntil = Date.now() + 30000;
            net = 'bad';
            lastErr = e && e.message ? e.message : ''; // покажем, только если человек включал микрофон
            emit();
            return null;
          });
      }
      return opening;
    }

    // ---------- отдельное соединение только для своих экрана и камеры ----------
    // В соединении голоса чужие дорожки то забираем, то закрываем; новая своя дорожка могла занять место закрытой,
    // и такой показ сервер звонков не раздавал (видел только сам показывающий). Здесь ничего не закрывается:
    // показ выключаем, убирая картинку из канала, а канал остаётся.
    // Каждый запуск показа или камеры — своё новое соединение и свой новый адрес (sid). Зрители всегда забирают
    // дорожку, которую ещё ни разу не забирали и не закрывали: повторный запуск, смена показывающего и любые
    // переключения не упираются в старые каналы. Остановили — соединение закрывается целиком.
    const pubs = new Map(); // kind → { s, track }
    function closePub(kind) {
      const p = pubs.get(kind);
      if (!p) return;
      pubs.delete(kind);
      try { p.s.close(); } catch (e) { /* ignore */ }
    }
    async function openPub(kind, track) {
      const s = new Engine.SfuSession(opts.scope, opts.uid, {
        onRemoteTrack: () => {},
        onBroken: () => setTimeout(() => repair(kind, s), 0),
        onState: (st) => { if (st === 'failed') repair(kind, s); },
      });
      const ent = { s, track };
      closePub(kind);
      pubs.set(kind, ent);
      try {
        await s.open();
        if (closed || pubs.get(kind) !== ent) { s.close(); return null; }
        await s.publish(kind, track);
      } catch (e) {
        if (pubs.get(kind) === ent) pubs.delete(kind);
        try { s.close(); } catch (e2) { /* ignore */ }
        lastErr = e && e.message ? e.message : lastErr;
        throw e;
      }
      return pubs.get(kind) === ent ? s.sid : null;
    }
    /** Соединение показа сломалось — тот же показ уходит в новое соединение, остальные узнают новый адрес */
    function repair(kind, s) {
      const p = pubs.get(kind);
      if (!p || p.s !== s || closed) return;
      const track = p.track;
      setTimeout(() => {
        if (closed || pubs.get(kind) !== p || !track || track.readyState !== 'live') return;
        openPub(kind, track).then((sid) => { if (sid && opts.onSession) opts.onSession(kind, sid); }).catch(() => {});
      }, 800);
    }

    function reset() {
      if (sfu) sfu.close();
      sfu = null; opening = null; lastAnnounce = ''; published = false; stallAt = 0;
      for (const p of peers.values()) { p.pulled = false; p.track = null; if (p.audio) { p.audio.srcObject = null; p.audio.remove(); p.audio = null; } }
      if (mic) { mic.onended = null; mic.stop(); mic = null; }
      if (mode !== 'off') setMode(mode); // переподключимся
      else session(); // слушать коллег — тоже через соединение
      emit();
    }

    async function ensureMic() {
      if (mic && mic.readyState === 'live' && published) return mic;
      if (!mic || mic.readyState !== 'live') {
        const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
        mic = stream.getAudioTracks()[0];
        // микрофон пропал (телефон свернули, звонок, сменили наушники) — включаем снова
        const mine = mic;
        mic.onended = () => { if (mic !== mine) return; mic = null; published = false; announce(); if (mode !== 'off' && !closed) setTimeout(() => { if (!mic && mode !== 'off' && !closed) setMode(mode); }, 800); };
      }
      mic.enabled = talking();
      const s = await session();
      if (!s) { mic.stop(); mic = null; throw new Error(lastErr || 'Голос не подключился. Попробуйте ещё раз чуть позже.'); }
      await s.publish('mic', mic);
      published = true;
      resume(); // iPhone ставит звук коллег на паузу, когда включается микрофон
      return mic;
    }

    let setting = null;
    async function setMode(next) {
      if (!supported()) { opts.onError && opts.onError('Этот браузер не умеет голос. Откройте офис в Chrome, Edge или Safari.'); return; }
      mode = next;
      if (setting) { await setting.catch(() => {}); if (mode !== next) return; }
      setting = (async () => {
        if (mode === 'off') {
          if (mic) { mic.onended = null; mic.stop(); if (sfu) sfu.publish('mic', null).catch(() => {}); mic = null; }
          published = false;
        } else {
          try { await ensureMic(); } catch (e) {
            mode = 'off';
            const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
            const busy = e && (e.name === 'NotReadableError' || e.name === 'AbortError');
            const none = e && (e.name === 'NotFoundError' || e.name === 'OverconstrainedError');
            const text = denied ? 'Браузер не дал микрофон. Разрешите его в настройках сайта.'
              : busy ? 'Микрофон занят другой программой (Zoom, Teams, другая вкладка). Закройте её и включите снова.'
                : none ? 'Микрофон не найден. Подключите наушники с микрофоном или проверьте настройки устройства.'
                  : (e && e.message) || 'Микрофон не включился.';
            opts.onError && opts.onError(text, denied ? 'denied' : busy ? 'busy' : none ? 'none' : 'other');
          }
        }
        if (mic) mic.enabled = talking();
        announce();
        emit();
      })();
      try { await setting; } finally { setting = null; }
    }

    /** Держу V — говорю. Если микрофон был выключен, он включается в режиме «пока держу» */
    function hold(on) {
      if (held === !!on) return;
      held = !!on;
      if (held && mode === 'off') { setMode('ptt'); return; }
      if (mic) mic.enabled = talking();
      emit();
    }

    /** «Не беспокоить» или звонок 1 на 1: вас не слышно, и вы не слышите */
    function setQuiet(on) {
      if (quiet === !!on) return;
      quiet = !!on;
      if (mic) mic.enabled = talking();
      for (const p of peers.values()) applyGain(p);
      announce();
      emit();
    }

    function setPeer(uid, v) {
      const p = peers.get(uid) || { sid: null, mic: false, gain: 0, heardAt: 0, audio: null, pulled: false, retryAt: 0 };
      if (p.sid && p.sid !== v.sid) drop(p);
      p.sid = v.sid || null;
      p.mic = !!v.mic;
      if (p.mic) p.retryAt = 0; // включил микрофон — забираем сразу
      peers.set(uid, p);
      if (!p.mic) drop(p);
    }
    function drop(p) {
      if (p.pulled && sfu && p.sid) sfu.drop(p.sid).catch(() => {});
      p.pulled = false; p.track = null; p.blocked = false; p.bytes = 0; p.flowAt = 0;
      if (p.audio) { p.audio.srcObject = null; p.audio.remove(); p.audio = null; }
    }
    function removePeer(uid) { const p = peers.get(uid); if (p) { drop(p); peers.delete(uid); } }

    /** gains: Map uid → громкость (0..1) по расстоянию и стенам; зовём несколько раз в секунду */
    function update(gains) {
      const now = Date.now();
      if (stallAt && now - stallAt > STALL_MS && sfu) { net = 'bad'; reset(); return; }
      const list = [];
      for (const [uid, p] of peers) {
        p.gain = quiet ? 0 : (gains.get(uid) || 0);
        if (p.mic && p.sid) list.push({ uid, gain: p.gain });
      }
      const want = new Set(pickSpeakers(list).map((x) => x.uid));
      for (const [uid, p] of peers) {
        if (want.has(uid)) p.heardAt = now;
        applyGain(p);
        if (p.pulled && !want.has(uid) && now - p.heardAt > DROP_MS) drop(p);
        // забрали, а звук так и не пришёл — заберём заново
        else if (p.pulled && !p.track && now - p.pulledAt > TRACK_WAIT) { drop(p); p.retryAt = now + RETRY_MS; }
      }
      const need = [...want].map((uid) => peers.get(uid)).filter((p) => !p.pulled && now >= (p.retryAt || 0));
      if (need.length) {
        Promise.resolve(session()).then((s) => {
          if (!s) return;
          const fresh = need.filter((p) => !p.pulled && p.sid);
          fresh.forEach((p) => { p.pulled = true; p.pulledAt = Date.now(); });
          if (!fresh.length) return;
          const name = (p) => `${uidOf(p)}-mic`;
          s.pull(fresh.map((p) => ({ sessionId: p.sid, trackName: name(p) }))).then((res) => {
            // сервер не нашёл дорожку: человек ещё подключается — повторим чуть позже
            const failed = new Set(((res && res.failed) || []).map((t) => `${t.sessionId}/${t.trackName}`));
            fresh.forEach((p) => { if (failed.has(`${p.sid}/${name(p)}`)) { p.pulled = false; p.retryAt = Date.now() + RETRY_MS; } });
          }).catch(() => { fresh.forEach((p) => { p.pulled = false; p.retryAt = Date.now() + RETRY_MS; }); });
        });
      } else if (!sfu && !opening && peers.size) session(); // слушать можно и с выключенным микрофоном
      emit();
    }
    const uidOf = (p) => { for (const [uid, x] of peers) if (x === p) return uid; return ''; };

    /** Браузер мог не дать играть звук до первого нажатия — пробуем ещё раз */
    function resume() { for (const p of peers.values()) if (p.audio && (p.audio.paused || p.blocked)) playAudio(p); }
    const onGesture = () => resume();
    // на телефоне «нажатие» для браузера — это отпускание пальца, а не касание
    ['pointerup', 'touchend', 'click', 'keydown'].forEach((ev) => window.addEventListener(ev, onGesture, true));
    const onVisible = () => {
      if (document.visibilityState !== 'visible') return;
      resume();
      if (mode !== 'off' && (!mic || mic.readyState !== 'live')) { mic = null; published = false; setMode(mode); }
    };
    document.addEventListener('visibilitychange', onVisible);

    // раз в 2 с: от кого реально идёт звук (байты растут) — для «кто кого слышит» и проверки звука
    let lastStats = null;
    const statTimer = setInterval(async () => {
      if (!sfu || !sfu.stats) return;
      const st = await sfu.stats();
      lastStats = st;
      if (st.state === 'connected') net = 'ok';
      const now = Date.now();
      for (const [uid, p] of peers) {
        if (!p.pulled || !p.sid) continue;
        const x = st.inbound[`${p.sid}/${uid}-mic`];
        if (x && x.bytes > (p.bytes || 0)) { p.flowAt = now; p.bytes = x.bytes; }
      }
    }, 2000);
    /** Кого я слышу прямо сейчас: звук идёт и играет */
    function hearing() {
      const now = Date.now();
      return [...peers.entries()].filter(([, p]) => p.audio && !p.blocked && !p.audio.paused && !quiet && p.gain > 0.01 && now - (p.flowAt || 0) < 6000).map(([uid]) => uid);
    }
    /** Подробности для проверки звука */
    function diag() {
      const now = Date.now();
      const list = [...peers.entries()].map(([uid, p]) => ({
        uid, mic: p.mic, gain: p.gain, pulled: p.pulled, track: !!p.track, blocked: !!p.blocked,
        playing: !!(p.audio && !p.audio.paused), flow: now - (p.flowAt || 0) < 6000,
      }));
      return { net, sfu: !!sfu, path: lastStats ? lastStats.path : '', state: lastStats ? lastStats.state : '', mic: !!(mic && mic.readyState === 'live'), published, mode, quiet, err: lastErr, peers: list, fixedVolume: volumeFixed() };
    }

    function close() {
      closed = true;
      clearInterval(statTimer);
      ['pointerup', 'touchend', 'click', 'keydown'].forEach((ev) => window.removeEventListener(ev, onGesture, true));
      document.removeEventListener('visibilitychange', onVisible);
      if (mic) { mic.onended = null; mic.stop(); mic = null; }
      for (const p of peers.values()) drop(p);
      peers.clear();
      if (sfu) sfu.close();
      sfu = null;
      for (const k of [...pubs.keys()]) closePub(k);
      box.remove();
    }

    /** Проверка звука: «Переподключить» — открыть соединение заново, не ждать 30 с */
    function reconnect() { failUntil = 0; lastErr = ''; net = ''; reset(); }

    /** Комната переподключилась: сказать ещё раз, где мой голос */
    function reannounce() { lastAnnounce = ''; if (sfu) announce(); }

    // ---------- показ в переговорной: свои дорожки экрана и камеры, чужие — по запросу ----------
    /** Отправить экран или камеру (track = null — выключить) */
    async function publishTrack(kind, track) {
      if (!track) { closePub(kind); return null; }
      const sid = await openPub(kind, track);
      if (!sid) throw new Error(lastErr || 'Соединение с сервером звонков не открылось. Попробуйте чуть позже.');
      return sid;
    }
    /** Забрать экран или камеру коллеги: onTrack(track) зовётся, когда дорожка пришла */
    async function pullTrack(sid, uid, kind, onTrack) {
      const s = await session();
      if (!s) throw new Error(lastErr || 'Соединение с сервером звонков не открылось.');
      const name = `${uid}-${kind}`;
      waits.set(`${sid}/${name}`, onTrack);
      // дорожку могли ещё не довезти до сервера — несколько попыток
      let cur = s;
      for (let i = 0; i < 5; i++) {
        let res = null;
        try { res = await cur.pull([{ sessionId: sid, trackName: name }]); } catch (e) {
          // соединение пересоздаётся — подождём новое и попробуем ещё раз
          if (!cur.broken) throw e;
          await new Promise((r) => setTimeout(r, 800));
          cur = await session();
          if (!cur) throw e;
          continue;
        }
        if (!res || !res.failed || !res.failed.length) return;
        if (!waits.has(`${sid}/${name}`)) return;
        await new Promise((r) => setTimeout(r, 1500));
      }
      throw new Error('Картинка не пришла.');
    }
    function releaseTrack(sid, uid, kind) {
      const name = `${uid}-${kind}`;
      waits.delete(`${sid}/${name}`);
      if (sfu && sfu.dropTrack) sfu.dropTrack(sid, name).catch(() => {});
    }
    /** Для записи: голоса, которые сейчас слышно (uid → MediaStream), и мой микрофон */
    function voices() {
      const out = new Map();
      for (const [uid, p] of peers) if (p.audio && p.audio.srcObject && p.gain > 0.01) out.set(uid, p.audio.srcObject);
      return out;
    }
    const micTrack = () => (mic && mic.readyState === 'live' && talking() ? mic : null);
    /** Свой микрофон для индикатора громкости (даже когда он на паузе) */
    const rawMic = () => (mic && mic.readyState === 'live' ? mic : null);

    return { reconnect, publishTrack, pullTrack, releaseTrack, voices, micTrack, rawMic, hearing, diag, sid: () => (sfu ? sfu.sid : null), supported, setMode, hold, setQuiet, setPeer, removePeer, update, resume, reannounce, close, state, mode: () => mode };
  }

  return Object.assign(api, { create });
});
