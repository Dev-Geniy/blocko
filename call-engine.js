// =====================================================================
// Движок звонков Blocko: Cloudflare Realtime (группа) и плитки участников.
//
// BlockoCallEngine.SfuSession — одно соединение с Cloudflare Realtime через наш сервер
//   (callSfu): open() → publish('mic'|'cam'|'screen', track) → pull([{ sessionId, trackName }]).
//   Дорожки закрываются с пересогласованием; если описание соединения всё же разошлось — onBroken(e),
//   и соединение открывают заново.
//   Камеру выключаем без пересогласования: sender.replaceTrack(null). Переговоры идут по одному.
// BlockoCallEngine.Stage — плитки участников в окне звонка: видео или аватар, имя,
//   выключенный микрофон, поднятая рука, подсветка того, кто говорит. Звук — скрытые <audio>.
// Используют video-call.js (созвон проекта) и звонки 1 на 1.
// =====================================================================
(function (global) {
  'use strict';

  const SFU_ICE = [{ urls: 'stun:stun.cloudflare.com:3478' }];
  // TURN Cloudflare (через наш сервер, callIce): без него в сетях, где закрыт UDP (офисный Wi-Fi,
  // часть мобильных сетей), соединение со звуком не открывалось — человека «не слышно».
  let iceCache = null;
  async function sfuIce() {
    if (iceCache && iceCache.until > Date.now()) return iceCache.list;
    try {
      const r = await Promise.race([api().call('callIce', {}), new Promise((res) => setTimeout(() => res(null), 4000))]);
      const list = r && Array.isArray(r.iceServers) && r.iceServers.length ? r.iceServers : null;
      if (list) { iceCache = { list, until: Date.now() + 3600 * 1000 }; return list; }
    } catch (e) { /* без TURN: только STUN */ }
    return SFU_ICE;
  }
  const api = () => global.BlockoAPI;
  const esc = (s) => String(s == null ? '' : s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  /** Очередь: переговоры WebRTC строго по одному */
  class Queue {
    constructor() { this.p = Promise.resolve(); }
    run(fn) {
      const r = this.p.then(fn, fn);
      this.p = r.catch(() => {});
      return r;
    }
  }

  class SfuSession {
    /**
     * scope — «b:<boardId>» или «c:<callId>»; uid — мой id (имя дорожки «<uid>-mic»)
     * onRemoteTrack({ sessionId, trackName, track }) — пришла дорожка участника
     * onState(state) — состояние соединения (connected / failed / …)
     */
    constructor(scope, uid, opts = {}) {
      this.scope = scope;
      this.uid = uid;
      this.q = new Queue();
      this.sid = null;
      this.pc = null;
      this.local = new Map(); // kind → { transceiver, mid, track }
      this.remote = new Map(); // «sid/trackName» → { sessionId, trackName, mid, track }
      this.byMid = new Map();
      this.pending = new Map(); // mid → track (если ontrack пришёл раньше ответа сервера)
      this.onRemoteTrack = opts.onRemoteTrack || (() => {});
      this.onState = opts.onState || (() => {});
      this.closed = false;
      this.RTC = opts.RTCPeerConnection || global.RTCPeerConnection;
      this.opts = opts;
    }

    call(op, extra) { return api().call('callSfu', { scope: this.scope, op, sessionId: this.sid, ...extra }); }

    async open() {
      if (!this.RTC) throw Object.assign(new Error('Браузер не поддерживает звонки'), { code: 'no-webrtc' });
      const ice = this.opts.iceServers || (this.RTC === global.RTCPeerConnection ? await sfuIce() : SFU_ICE);
      if (this.closed) throw new Error('closed');
      this.pc = new this.RTC({ iceServers: ice, bundlePolicy: 'max-bundle' });
      this.pc.ontrack = (e) => {
        const mid = e.transceiver && e.transceiver.mid;
        const key = this.byMid.get(mid);
        const r = key && this.remote.get(key);
        if (r) { r.track = e.track; this.onRemoteTrack(r); } else if (mid != null) this.pending.set(mid, e.track);
      };
      this.pc.onconnectionstatechange = () => { if (this.pc) this.onState(this.pc.connectionState); };
      const r = await api().call('callSfu', { scope: this.scope, op: 'new' });
      this.sid = r.sessionId;
      return this.sid;
    }

    /** Отправить свою дорожку (или заменить; track = null — выключить, не закрывая) */
    publish(kind, track) {
      return this.q.run(async () => {
        if (this.closed) return null;
        const cur = this.local.get(kind);
        if (cur) {
          await cur.transceiver.sender.replaceTrack(track || null);
          cur.track = track || null;
          return cur;
        }
        if (!track) return null;
        const tr = this.pc.addTransceiver(track, { direction: 'sendonly' });
        try {
          await this.pc.setLocalDescription(await this.pc.createOffer());
          const res = await this.call('push', {
            sessionDescription: { type: 'offer', sdp: this.pc.localDescription.sdp },
            tracks: [{ mid: tr.mid, trackName: `${this.uid}-${kind}` }],
          });
          await this.pc.setRemoteDescription(res.sessionDescription);
        } catch (e) {
          // Сервер не принял (например, кончились минуты видео) — откатываем
          try { if (this.pc.signalingState === 'have-local-offer') await this.pc.setLocalDescription({ type: 'rollback' }); } catch (e2) { /* ignore */ }
          try { tr.stop(); } catch (e2) { /* ignore */ }
          this.sdpBroken(e);
          throw e;
        }
        const ent = { transceiver: tr, mid: tr.mid, track };
        this.local.set(kind, ent);
        return ent;
      });
    }

    /** Есть ли уже канал для этой дорожки (тогда включение — без сервера) */
    has(kind) { return this.local.has(kind); }

    /** Забрать дорожки других участников: [{ sessionId, trackName }] → { got, failed } (failed — сервер не нашёл, можно повторить) */
    pull(list) {
      return this.q.run(async () => {
        if (this.closed) return { got: [], failed: [] };
        // уже забранная дорожка: отдаём её ещё раз (её ждёт новый зритель, например экран после квадратика камеры)
        const again = [];
        (list || []).forEach((t) => {
          const r = t && this.remote.get(`${t.sessionId}/${t.trackName}`);
          if (r && r.track && r.track.readyState === 'live') again.push(r);
        });
        again.forEach((r) => this.onRemoteTrack(r));
        const want = (list || []).filter((t) => t && t.sessionId && t.trackName && !this.remote.has(`${t.sessionId}/${t.trackName}`));
        if (!want.length) return { got: again.map((r) => `${r.sessionId}/${r.trackName}`), failed: [] };
        const res = await this.call('pull', { tracks: want.map((t) => ({ sessionId: t.sessionId, trackName: t.trackName })) });
        const got = [];
        (res.tracks || []).forEach((t) => {
          if (t.errorCode || t.mid == null) return;
          const key = `${t.sessionId}/${t.trackName}`;
          this.remote.set(key, { sessionId: t.sessionId, trackName: t.trackName, mid: String(t.mid), track: null });
          this.byMid.set(String(t.mid), key);
          got.push(key);
        });
        if (res.requiresImmediateRenegotiation && res.sessionDescription) {
          try {
            await this.pc.setRemoteDescription(res.sessionDescription);
            await this.pc.setLocalDescription(await this.pc.createAnswer());
          } catch (e) {
            this.sdpBroken(e);
            throw e;
          }
          await this.call('renegotiate', { sessionDescription: { type: 'answer', sdp: this.pc.localDescription.sdp } });
        }
        got.forEach((key) => {
          const r = this.remote.get(key);
          const tr = r && this.pending.get(r.mid);
          if (tr) { this.pending.delete(r.mid); r.track = tr; this.onRemoteTrack(r); }
        });
        const failed = want.filter((t) => !got.includes(`${t.sessionId}/${t.trackName}`));
        return { got, failed };
      });
    }

    /** Состояние для проверки звука: соединение, тип пути (напрямую / через TURN), сколько пришло звука от каждого */
    async stats() {
      const out = { state: this.pc ? this.pc.connectionState : 'closed', path: '', inbound: {} };
      if (!this.pc || !this.pc.getStats) return out;
      try {
        const rep = await this.pc.getStats();
        const cands = {};
        let pair = null;
        rep.forEach((x) => {
          if (x.type === 'local-candidate') cands[x.id] = x.candidateType;
          if (x.type === 'candidate-pair' && (x.nominated || x.selected) && x.state === 'succeeded') pair = x;
          if (x.type === 'inbound-rtp' && x.kind === 'audio' && x.mid != null) {
            const key = this.byMid.get(String(x.mid));
            if (key) out.inbound[key] = { bytes: x.bytesReceived || 0, level: x.audioLevel || 0 };
          }
        });
        if (pair) out.path = cands[pair.localCandidateId] || '';
      } catch (e) { /* без подробностей */ }
      return out;
    }

    /** Участник ушёл: закрываем его дорожки у себя */
    drop(sessionId) {
      return this.q.run(async () => {
        const mids = [];
        this.remote.forEach((r, key) => {
          if (r.sessionId !== sessionId) return;
          mids.push({ mid: r.mid });
          this.remote.delete(key);
          this.byMid.delete(r.mid);
        });
        if (!mids.length || this.closed) return;
        await this.closeMids(mids.map((m) => m.mid));
      });
    }

    /**
     * Закрыть дорожки по mid с пересогласованием: свои приёмники останавливаем, отправляем offer, сервер отвечает.
     * Раньше закрывали «силой» без пересогласования — описание соединения у нас и у сервера расходилось,
     * и следующий показ экрана падал с «Transceiver type does not match media description type».
     */
    async closeMids(mids) {
      const pc = this.pc;
      if (!pc || !mids.length) return;
      const all = pc.getTransceivers ? pc.getTransceivers() : [];
      const stopped = all.filter((t) => t.mid != null && mids.includes(String(t.mid)));
      // закрыть последний живой канал нельзя: описание без единого канала браузер не принимает (no BUNDLE group).
      // Такой канал просто оставляем: показ, который он принимал, уже закончился, данных по нему нет
      if (!all.some((t) => !t.stopped && t.currentDirection !== 'stopped' && !stopped.includes(t))) return;
      for (const t of stopped) { try { t.stop(); } catch (e) { /* уже остановлен */ } }
      try {
        await pc.setLocalDescription(await pc.createOffer());
        const res = await this.call('close', { tracks: mids.map((mid) => ({ mid })), force: false, sessionDescription: { type: 'offer', sdp: pc.localDescription.sdp } });
        if (res && res.sessionDescription && pc.signalingState === 'have-local-offer') await pc.setRemoteDescription(res.sessionDescription);
      } catch (e) {
        try { if (pc.signalingState === 'have-local-offer') await pc.setLocalDescription({ type: 'rollback' }); } catch (e2) { /* ignore */ }
        try { await this.call('close', { tracks: mids.map((mid) => ({ mid })), force: true }); } catch (e2) { /* дорожки и так закроются */ }
        if (this.sdpBroken(e)) throw e;
      }
    }

    /** Ошибка самого соединения (не сервера): описание разошлось — такое соединение надо открыть заново */
    sdpBroken(e) {
      const bad = !!e && (/^(InvalidStateError|InvalidAccessError|OperationError|InvalidModificationError)$/.test(e.name || '')
        || /createOffer|createAnswer|setRemoteDescription|setLocalDescription|Transceiver|media description/i.test(e.message || ''));
      if (bad && !this.broken) { this.broken = true; try { (this.opts.onBroken || (() => {}))(e); } catch (e2) { /* ignore */ } }
      return bad;
    }

    /** Перестать забирать одну дорожку участника (например, его экран), не трогая остальные */
    dropTrack(sessionId, trackName) {
      return this.q.run(async () => {
        const key = `${sessionId}/${trackName}`;
        const r = this.remote.get(key);
        if (!r) return;
        this.remote.delete(key);
        this.byMid.delete(r.mid);
        if (this.closed) return;
        await this.closeMids([r.mid]);
      });
    }

    close() {
      this.closed = true;
      if (this.pc) { try { this.pc.close(); } catch (e) { /* ignore */ } }
      this.pc = null;
    }
  }

  // ---------- плитки участников ----------
  const initial = (name) => esc(String(name || '?').trim().charAt(0).toUpperCase() || '?');

  class Stage {
    /** root — элемент окна, куда кладём сетку */
    constructor(root) {
      this.root = root;
      this.grid = document.createElement('div');
      this.grid.setAttribute('data-call-grid', '');
      this.grid.className = 'absolute inset-0 p-2 sm:p-3 grid gap-2 sm:gap-3 content-center';
      this.audio = document.createElement('div');
      this.audio.className = 'hidden';
      root.appendChild(this.grid);
      root.appendChild(this.audio);
      this.tiles = new Map();
      this.meters = new Map();
      this.speaking = new Set();
      this.focus = null;
      this.timer = setInterval(() => this.levels(), 250);
    }

    /** peers: [{ uid, name, avatar, me, video, audio, mic, cam, scr, hand, hide }] (hide — плитку не видно, звук играет) */
    render(peers) {
      const seen = new Set();
      const n = Math.max(1, peers.filter((p) => !p.hide).length);
      const cols = n <= 1 ? 1 : n <= 4 ? 2 : n <= 9 ? 3 : 4;
      this.grid.style.gridTemplateColumns = `repeat(${cols}, minmax(0, 1fr))`;
      peers.forEach((p) => {
        seen.add(p.uid);
        let t = this.tiles.get(p.uid);
        if (!t) t = this.tile(p);
        this.paint(t, p);
      });
      this.tiles.forEach((t, uid) => {
        if (seen.has(uid)) return;
        t.el.remove();
        if (t.audioEl) t.audioEl.remove();
        this.tiles.delete(uid);
        this.meters.delete(uid);
      });
    }

    tile(p) {
      const el = document.createElement('div');
      el.setAttribute('data-call-tile', p.uid);
      el.className = 'relative aspect-video min-h-0 rounded-xl overflow-hidden bg-gray-900 ring-2 ring-transparent transition-shadow';
      el.innerHTML = `
        <video data-tile-video autoplay playsinline ${p.me ? 'muted' : ''} class="absolute inset-0 w-full h-full object-cover hidden" ${p.me ? 'style="transform:scaleX(-1)"' : ''}></video>
        <div data-tile-face class="absolute inset-0 flex items-center justify-center">
          <span data-tile-avatar class="w-14 h-14 sm:w-20 sm:h-20 rounded-full bg-white/10 text-white text-2xl sm:text-3xl font-bold flex items-center justify-center overflow-hidden"></span>
        </div>
        <div class="absolute left-2 bottom-2 right-2 flex items-center gap-1.5 min-w-0">
          <span data-tile-mic class="hidden w-6 h-6 rounded-full bg-red-600/90 text-white items-center justify-center shrink-0"><i data-lucide="mic-off" class="w-3.5 h-3.5"></i></span>
          <span data-tile-name class="px-2 py-0.5 rounded-md bg-black/50 text-white text-xs font-medium truncate"></span>
        </div>
        <span data-tile-hand class="hidden absolute top-2 right-2 w-8 h-8 rounded-full bg-amber-400 text-gray-900 items-center justify-center text-base" title="Поднял руку">✋</span>
        <span data-tile-scr class="hidden absolute top-2 left-2 px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[11px] font-semibold">Показывает экран</span>`;
      this.grid.appendChild(el);
      const t = { el, video: el.querySelector('[data-tile-video]'), vTrack: null, aTrack: null, audioEl: null };
      if (global.lucide) global.lucide.createIcons({ root: el });
      this.tiles.set(p.uid, t);
      return t;
    }

    paint(t, p) {
      const q = (s) => t.el.querySelector(s);
      t.el.classList.toggle('hidden', !!p.hide);
      q('[data-tile-name]').textContent = p.me ? `${p.name || 'Вы'} (вы)` : (p.name || 'Участник');
      const av = q('[data-tile-avatar]');
      const pic = typeof p.avatar === 'string' && /^https:\/\//.test(p.avatar) ? p.avatar : '';
      const want = pic ? `<img src="${esc(pic)}" alt="" class="w-full h-full object-cover">` : initial(p.name);
      if (av.getAttribute('data-for') !== want) { av.innerHTML = want; av.setAttribute('data-for', want); }
      const showVideo = !!(p.video && (p.cam || p.scr));
      if (t.vTrack !== (p.video || null)) {
        t.vTrack = p.video || null;
        try { t.video.srcObject = t.vTrack ? new MediaStream([t.vTrack]) : null; } catch (e) { /* ignore */ }
        if (t.vTrack) { try { const pl = t.video.play(); if (pl && pl.catch) pl.catch(() => {}); } catch (e) { /* ignore */ } }
      }
      t.video.classList.toggle('hidden', !showVideo);
      t.video.style.objectFit = p.scr ? 'contain' : 'cover';
      if (p.me) t.video.style.transform = p.scr ? '' : 'scaleX(-1)';
      q('[data-tile-face]').classList.toggle('hidden', showVideo);
      const mic = q('[data-tile-mic]');
      mic.classList.toggle('hidden', !!p.mic);
      mic.classList.toggle('inline-flex', !p.mic);
      const hand = q('[data-tile-hand]');
      hand.classList.toggle('hidden', !p.hand);
      hand.classList.toggle('inline-flex', !!p.hand);
      q('[data-tile-scr]').classList.toggle('hidden', !p.scr);
      // Звук: чужой — в скрытом <audio>; свой не играем (эхо)
      if (!p.me && t.aTrack !== (p.audio || null)) {
        t.aTrack = p.audio || null;
        if (!t.audioEl) { t.audioEl = document.createElement('audio'); t.audioEl.autoplay = true; this.audio.appendChild(t.audioEl); }
        try { t.audioEl.srcObject = t.aTrack ? new MediaStream([t.aTrack]) : null; } catch (e) { /* ignore */ }
        if (t.aTrack) { try { const pl = t.audioEl.play(); if (pl && pl.catch) pl.catch(() => {}); } catch (e) { /* ignore */ } }
      }
      if (p.audio && p.mic) this.meter(p.uid, p.audio); else this.meters.delete(p.uid);
    }

    /** Кто говорит — зелёная рамка (уровень звука раз в 250 мс) */
    meter(uid, track) {
      const cur = this.meters.get(uid);
      if (cur && cur.track === track) return;
      const AC = global.AudioContext || global.webkitAudioContext;
      if (!AC) return;
      try {
        if (!this.ctx) this.ctx = new AC();
        const an = this.ctx.createAnalyser();
        an.fftSize = 256;
        this.ctx.createMediaStreamSource(new MediaStream([track])).connect(an);
        this.meters.set(uid, { track, an, buf: new Uint8Array(an.fftSize) });
      } catch (e) { /* без подсветки */ }
    }

    levels() {
      this.tiles.forEach((t, uid) => {
        const m = this.meters.get(uid);
        let on = false;
        if (m) {
          m.an.getByteTimeDomainData(m.buf);
          let peak = 0;
          for (let i = 0; i < m.buf.length; i++) peak = Math.max(peak, Math.abs(m.buf[i] - 128));
          on = peak > 12;
        }
        t.el.classList.toggle('ring-emerald-400', on);
        t.el.classList.toggle('ring-transparent', !on);
      });
    }

    destroy() {
      clearInterval(this.timer);
      if (this.ctx) { try { this.ctx.close(); } catch (e) { /* ignore */ } }
      this.grid.remove();
      this.audio.remove();
      this.tiles.clear();
      this.meters.clear();
    }
  }

  /** Короткий звук: входящий звонок (повторяется), гудок для звонящего */
  function tone(kind = 'ring') {
    const AC = global.AudioContext || global.webkitAudioContext;
    if (!AC) return { stop() {} };
    let ctx;
    try { ctx = new AC(); } catch (e) { return { stop() {} }; }
    let stopped = false;
    const beep = (f, at, dur) => {
      const o = ctx.createOscillator();
      const g = ctx.createGain();
      o.frequency.value = f;
      o.type = 'sine';
      g.gain.setValueAtTime(0, ctx.currentTime + at);
      g.gain.linearRampToValueAtTime(0.18, ctx.currentTime + at + 0.02);
      g.gain.linearRampToValueAtTime(0, ctx.currentTime + at + dur);
      o.connect(g).connect(ctx.destination);
      o.start(ctx.currentTime + at);
      o.stop(ctx.currentTime + at + dur + 0.05);
    };
    const once = () => {
      if (stopped) return;
      if (kind === 'ring') { beep(880, 0, 0.18); beep(660, 0.22, 0.18); beep(880, 0.44, 0.18); }
      else beep(425, 0, 1.0);
    };
    once();
    const id = setInterval(once, kind === 'ring' ? 2000 : 4000);
    return { stop() { stopped = true; clearInterval(id); try { ctx.close(); } catch (e) { /* ignore */ } } };
  }

  global.BlockoCallEngine = { SfuSession, Stage, Queue, tone, esc };
})(window);
