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
  const MAX_PULL = 8; // слушаем не больше 8 самых громких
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

  /**
   * opts: { scope, uid, announce({ sid, mic }), onState(state), onError(text) }
   * state: { mode: 'off'|'on'|'ptt', talking, muted, listening, n }
   */
  function create(opts) {
    const Engine = window.BlockoCallEngine;
    const peers = new Map(); // uid → { sid, mic, gain, heardAt, audio }
    let sfu = null, opening = null, closed = false;
    let mode = 'off', held = false, quiet = false;
    let mic = null; // MediaStreamTrack
    let lastAnnounce = '';
    const waits = new Map(); // «sid/trackName» → (track) => …: дорожки показа, которые мы забрали
    let failUntil = 0, lastErr = ''; // не подключилось — пробуем снова не раньше чем через 30 с
    const box = document.createElement('div');
    box.hidden = true;
    document.body.appendChild(box);

    const supported = () => !!(Engine && window.RTCPeerConnection && navigator.mediaDevices && navigator.mediaDevices.getUserMedia);
    const talking = () => !quiet && (mode === 'on' || (mode === 'ptt' && held));
    const state = () => ({ mode, talking: talking(), muted: quiet, listening: [...peers.values()].filter((p) => p.audio && p.gain > 0.01).length });
    const emit = () => { try { opts.onState && opts.onState(state()); } catch (e) { /* ignore */ } };

    function announce() {
      const msg = { sid: sfu && sfu.sid ? sfu.sid : null, mic: !quiet && mode !== 'off' && !!mic };
      const key = JSON.stringify(msg);
      if (key === lastAnnounce) return;
      lastAnnounce = key;
      opts.announce(msg);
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
                box.appendChild(p.audio);
              }
              p.audio.srcObject = new MediaStream([r.track]);
              p.audio.volume = Math.min(1, Math.max(0, p.gain || 0));
              p.audio.play().catch(() => {});
            }
          },
          onState: (st) => { if (st === 'failed') reset(); },
        });
        opening = s.open().then(() => { if (closed) { s.close(); return null; } sfu = s; announce(); return s; })
          .catch((e) => {
            opening = null;
            failUntil = Date.now() + 30000;
            lastErr = e && e.message ? e.message : ''; // покажем, только если человек включал микрофон
            return null;
          });
      }
      return opening;
    }

    function reset() {
      if (sfu) sfu.close();
      sfu = null; opening = null; lastAnnounce = '';
      for (const p of peers.values()) { p.pulled = false; if (p.audio) { p.audio.srcObject = null; p.audio.remove(); p.audio = null; } }
      if (mic) { mic.stop(); mic = null; }
      if (mode !== 'off') setMode(mode); // переподключимся
      emit();
    }

    async function ensureMic() {
      if (mic && mic.readyState === 'live') return mic;
      const stream = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true } });
      mic = stream.getAudioTracks()[0];
      mic.enabled = talking();
      const s = await session();
      if (!s) { mic.stop(); mic = null; throw new Error(lastErr || 'Голос не подключился. Попробуйте ещё раз чуть позже.'); }
      await s.publish('mic', mic);
      return mic;
    }

    async function setMode(next) {
      if (!supported()) { opts.onError && opts.onError('Этот браузер не умеет голос. Откройте офис в Chrome, Edge или Safari.'); return; }
      mode = next;
      if (mode === 'off') {
        if (mic) { mic.stop(); if (sfu) sfu.publish('mic', null).catch(() => {}); mic = null; }
      } else {
        try { await ensureMic(); } catch (e) {
          mode = 'off';
          const denied = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError');
          opts.onError && opts.onError(denied ? 'Браузер не дал микрофон. Разрешите его в настройках сайта.' : (e && e.message) || 'Микрофон не включился.');
        }
      }
      if (mic) mic.enabled = talking();
      announce();
      emit();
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
      for (const p of peers.values()) if (p.audio) p.audio.muted = quiet;
      announce();
      emit();
    }

    function setPeer(uid, v) {
      const p = peers.get(uid) || { sid: null, mic: false, gain: 0, heardAt: 0, audio: null, pulled: false };
      if (p.sid && p.sid !== v.sid) drop(p);
      p.sid = v.sid || null;
      p.mic = !!v.mic;
      peers.set(uid, p);
      if (!p.mic) drop(p);
    }
    function drop(p) {
      if (p.pulled && sfu && p.sid) sfu.drop(p.sid).catch(() => {});
      p.pulled = false;
      if (p.audio) { p.audio.srcObject = null; p.audio.remove(); p.audio = null; }
    }
    function removePeer(uid) { const p = peers.get(uid); if (p) { drop(p); peers.delete(uid); } }

    /** gains: Map uid → громкость (0..1) по расстоянию и стенам; зовём несколько раз в секунду */
    function update(gains) {
      const now = Date.now();
      const list = [];
      for (const [uid, p] of peers) {
        p.gain = quiet ? 0 : (gains.get(uid) || 0);
        if (p.mic && p.sid) list.push({ uid, gain: p.gain });
      }
      const want = new Set(pickSpeakers(list).map((x) => x.uid));
      for (const [uid, p] of peers) {
        if (want.has(uid)) p.heardAt = now;
        if (p.audio) p.audio.volume = Math.min(1, Math.max(0, p.gain));
        if (p.pulled && !want.has(uid) && now - p.heardAt > DROP_MS) drop(p);
      }
      const need = [...want].map((uid) => peers.get(uid)).filter((p) => !p.pulled);
      if (need.length) {
        Promise.resolve(session()).then((s) => {
          if (!s) return;
          const fresh = need.filter((p) => !p.pulled && p.sid);
          fresh.forEach((p) => { p.pulled = true; });
          if (fresh.length) s.pull(fresh.map((p) => ({ sessionId: p.sid, trackName: `${uidOf(p)}-mic` }))).catch(() => { fresh.forEach((p) => { p.pulled = false; }); });
        });
      }
    }
    const uidOf = (p) => { for (const [uid, x] of peers) if (x === p) return uid; return ''; };

    /** Браузер мог не дать играть звук до первого нажатия — пробуем ещё раз */
    function resume() { for (const p of peers.values()) if (p.audio && p.audio.paused) p.audio.play().catch(() => {}); }

    function close() {
      closed = true;
      if (mic) { mic.stop(); mic = null; }
      for (const p of peers.values()) drop(p);
      peers.clear();
      if (sfu) sfu.close();
      sfu = null;
      box.remove();
    }

    /** Комната переподключилась: сказать ещё раз, где мой голос */
    function reannounce() { lastAnnounce = ''; if (sfu) announce(); }

    // ---------- показ в переговорной: свои дорожки экрана и камеры, чужие — по запросу ----------
    /** Отправить экран или камеру (track = null — выключить) */
    async function publishTrack(kind, track) {
      const s = await session();
      if (!s) throw new Error(lastErr || 'Соединение с сервером звонков не открылось. Попробуйте чуть позже.');
      await s.publish(kind, track);
      return s.sid;
    }
    /** Забрать экран или камеру коллеги: onTrack(track) зовётся, когда дорожка пришла */
    async function pullTrack(sid, uid, kind, onTrack) {
      const s = await session();
      if (!s) throw new Error(lastErr || 'Соединение с сервером звонков не открылось.');
      const name = `${uid}-${kind}`;
      waits.set(`${sid}/${name}`, onTrack);
      await s.pull([{ sessionId: sid, trackName: name }]);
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

    return { publishTrack, pullTrack, releaseTrack, voices, micTrack, sid: () => (sfu ? sfu.sid : null), supported, setMode, hold, setQuiet, setPeer, removePeer, update, resume, reannounce, close, state, mode: () => mode };
  }

  return Object.assign(api, { create });
});
