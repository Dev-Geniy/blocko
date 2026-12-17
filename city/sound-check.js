// =====================================================================
// Blocko Office — проверка звука и видео.
//
// Одно окно отвечает на вопросы «меня слышно?» и «почему я не слышу Борю?»:
// - Микрофон: включён ли, разрешён ли браузером, полоска громкости «скажите что-нибудь».
// - Динамики: короткий сигнал тем же путём, что и голоса коллег, — «слышно / не слышно».
// - Связь: соединение со звуком открыто, напрямую или через запасной сервер (TURN).
// - Коллеги рядом: слышу ли я каждого и слышит ли он меня (каждый сообщает, от кого у него идёт звук).
// - Если что-то не так — короткая инструкция под ваше устройство: iPhone, Android, Mac, Windows.
//
// Чистая часть (тесты): platformOf, micTips, speakerTips, peerLine.
// В браузере: BlockoSoundCheck.open({ ... }) — окно в боковой панели офиса.
// =====================================================================
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  if (root) root.BlockoSoundCheck = api;
})(typeof window !== 'undefined' ? window : null, function () {
  'use strict';

  /** Устройство и браузер по строке браузера: { os: ios|android|mac|win|other, browser: safari|chrome|edge|firefox|yandex|other } */
  function platformOf(ua = '', touchMac = false) {
    const s = String(ua);
    let os = 'other';
    if (/iPhone|iPad|iPod/.test(s) || (touchMac && /Macintosh/.test(s))) os = 'ios';
    else if (/Android/.test(s)) os = 'android';
    else if (/Macintosh|Mac OS X/.test(s)) os = 'mac';
    else if (/Windows/.test(s)) os = 'win';
    let browser = 'other';
    if (/YaBrowser/.test(s)) browser = 'yandex';
    else if (/Edg\//.test(s)) browser = 'edge';
    else if (/Firefox|FxiOS/.test(s)) browser = 'firefox';
    else if (/Chrome|CriOS|Chromium/.test(s)) browser = 'chrome';
    else if (/Safari/.test(s)) browser = 'safari';
    return { os, browser };
  }

  /** Как разрешить микрофон (и камеру): шаги под устройство. why: denied | busy | none | other */
  function micTips(pf, why = 'denied') {
    const { os, browser } = pf || {};
    if (why === 'busy') return ['Закройте Zoom, Teams, Telegram-звонок или другую вкладку с созвоном: они держат микрофон.', 'Нажмите на микрофон в офисе ещё раз.'];
    if (why === 'none') return ['Подключите наушники с микрофоном или встроенный микрофон.', os === 'win' ? 'Windows: Параметры → Система → Звук → Ввод — выберите микрофон.' : os === 'mac' ? 'Mac: Системные настройки → Звук → Вход — выберите микрофон.' : 'Проверьте, что микрофон не выключен кнопкой на гарнитуре.'];
    if (os === 'ios') {
      return browser === 'chrome'
        ? ['iPhone → Настройки → Chrome → включите «Микрофон» и «Камера».', 'Вернитесь в офис и обновите страницу.']
        : ['В Safari нажмите «аА» слева от адреса → «Настройки веб-сайта» → Микрофон и Камера: «Разрешить».', 'Если там нет: iPhone → Настройки → Safari → Микрофон → «Разрешить».', 'Обновите страницу офиса.'];
    }
    if (os === 'android') return ['Нажмите на значок слева от адреса → «Разрешения» → Микрофон и Камера: «Разрешить».', 'Если не помогло: Настройки телефона → Приложения → Chrome → Разрешения → Микрофон → «Разрешить».', 'Обновите страницу офиса.'];
    const site = browser === 'safari'
      ? 'Safari → Настройки → Веб-сайты → Микрофон и Камера → для этого сайта «Разрешить».'
      : browser === 'firefox' ? 'Нажмите на значок микрофона слева от адреса → уберите запрет.'
        : 'Нажмите на значок слева от адреса (замок или ползунки) → Микрофон и Камера: «Разрешить».';
    const sys = os === 'mac' ? 'Mac: Системные настройки → Конфиденциальность и безопасность → Микрофон (и Камера) → включите для браузера.'
      : os === 'win' ? 'Windows: Параметры → Конфиденциальность → Микрофон (и Камера) → «Разрешить приложениям» и браузеру.' : '';
    return [site, sys, 'Обновите страницу офиса.'].filter(Boolean);
  }

  /** Сигнала не слышно: что проверить */
  function speakerTips(pf) {
    const { os } = pf || {};
    if (os === 'ios') return ['Прибавьте громкость кнопками сбоку, пока звучит сигнал.', 'Проверьте, не ушёл ли звук в наушники или колонку Bluetooth (Пункт управления → значок AirPlay).', 'Если не помогло — закройте вкладку и откройте офис снова.'];
    if (os === 'android') return ['Прибавьте громкость кнопками сбоку, пока звучит сигнал.', 'Проверьте, не подключены ли наушники Bluetooth.', 'Chrome: значок слева от адреса → «Настройки сайтов» → Звук: «Разрешить».'];
    return ['Проверьте громкость компьютера и что звук не выключен.', 'Вкладка не должна быть без звука: нажмите правой кнопкой на вкладку → «Включить звук на сайте».', os === 'win' ? 'Windows: значок динамика → выберите нужные колонки или наушники.' : os === 'mac' ? 'Mac: Пункт управления → Звук → выберите колонки или наушники.' : 'Выберите в системе нужные колонки или наушники.'];
  }

  /**
   * Строка про коллегу: слышу ли я его и слышит ли он меня.
   * d — из voice.diag().peers; hearsMe — true/false/null (неизвестно); myMic — мой микрофон на сервере
   * → { me: { ok, text }, them: { ok, text } } (ok: true хорошо, false плохо, null — не про звук)
   */
  function peerLine(d, hearsMe, myMic, near) {
    let me;
    if (!d || !d.mic) me = { ok: null, text: 'микрофон выключен' };
    else if (!(d.gain > 0.01)) me = { ok: null, text: 'далеко или за стеной' };
    else if (d.blocked) me = { ok: false, text: 'браузер не даёт играть звук — нажмите «Включить звук»' };
    else if (d.pulled && d.track && d.flow && d.playing) me = { ok: true, text: 'да' };
    else if (d.track && !d.flow) me = { ok: false, text: 'соединение есть, но звук не идёт' };
    else me = { ok: null, text: 'подключаюсь…' };
    let them;
    if (!myMic) them = { ok: null, text: 'ваш микрофон выключен' };
    else if (!near) them = { ok: null, text: 'далеко или за стеной' };
    else if (hearsMe === true) them = { ok: true, text: 'да' };
    else if (hearsMe === false) them = { ok: false, text: 'нет: ваш звук до коллеги не доходит' };
    else them = { ok: null, text: 'проверяю…' };
    return { me, them };
  }

  const api = { platformOf, micTips, speakerTips, peerLine };
  if (typeof document === 'undefined') return api;

  // =================== дальше — только в браузере ===================
  const tr = (v) => (v && window.BlockoI18n ? window.BlockoI18n.t(v) : v);
  const escH = (s) => String(s == null ? '' : s).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`);
  const pf = () => platformOf(navigator.userAgent, (navigator.maxTouchPoints || 0) > 1);

  /** Короткий сигнал (WAV) — играем через <audio>, как голоса коллег */
  function beepUrl() {
    const rate = 22050, dur = 0.9, n = Math.floor(rate * dur);
    const buf = new ArrayBuffer(44 + n * 2), v = new DataView(buf);
    const w = (o, s) => { for (let i = 0; i < s.length; i++) v.setUint8(o + i, s.charCodeAt(i)); };
    w(0, 'RIFF'); v.setUint32(4, 36 + n * 2, true); w(8, 'WAVE'); w(12, 'fmt ');
    v.setUint32(16, 16, true); v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, rate, true);
    v.setUint32(28, rate * 2, true); v.setUint16(32, 2, true); v.setUint16(34, 16, true); w(36, 'data'); v.setUint32(40, n * 2, true);
    for (let i = 0; i < n; i++) {
      const t = i / rate, f = t < 0.3 ? 660 : t < 0.6 ? 880 : 1100;
      const env = Math.min(1, (t % 0.3) * 40, (0.3 - (t % 0.3)) * 40);
      v.setInt16(44 + i * 2, Math.sin(2 * Math.PI * f * t) * env * 0.35 * 32767, true);
    }
    return URL.createObjectURL(new Blob([buf], { type: 'audio/wav' }));
  }

  /**
   * ctx: { voice, live, guest, sheet(title, html), body() → элемент, names(uid), near() → Map uid→gain,
   *        hearsMe(uid) → true|false|null, onClose(fn) }
   */
  function open(ctx) {
    const P = pf();
    let timer = null, meter = null, beep = null, speakerAns = null;
    const stop = () => { clearInterval(timer); timer = null; if (meter) { try { meter.ctx.close(); } catch (e) { /* ок */ } meter = null; } if (beep) { beep.pause(); URL.revokeObjectURL(beep.src); beep = null; } };
    const ok = (v) => (v === true ? '<span class="text-emerald-600">●</span>' : v === false ? '<span class="text-red-600">●</span>' : '<span class="text-gray-400">●</span>');
    const tips = (list) => `<ol class="mt-1 grid gap-1 list-decimal pl-5 text-gray-600 dark:text-gray-300">${list.map((x) => `<li>${escH(tr(x))}</li>`).join('')}</ol>`;
    const sec = (title, body) => `<section class="grid gap-1.5"><h3 class="font-semibold">${escH(tr(title))}</h3>${body}</section>`;
    const btn = (id, label, main) => `<button type="button" data-sc="${id}" class="h-10 px-3 rounded-xl ${main ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800'} font-semibold">${escH(tr(label))}</button>`;

    function paint() {
      const v = ctx.voice;
      const st = v ? v.state() : {};
      // динамики: сигнал тем же путём, что и голоса коллег
      let spk = `<div class="flex flex-wrap gap-2">${btn('beep', 'Проиграть сигнал', !speakerAns)}</div>`;
      if (speakerAns === 'ask') spk += `<p>${escH(tr('Слышите сигнал?'))}</p><div class="flex gap-2">${btn('spkYes', 'Да, слышно', true)}${btn('spkNo', 'Не слышно')}</div>`;
      if (speakerAns === 'yes') spk += `<p>${ok(true)} ${escH(tr('Динамики работают.'))}</p>`;
      if (speakerAns === 'no') spk += `<p>${ok(false)} ${escH(tr('Сигнала не слышно. Проверьте:'))}</p>${tips(speakerTips(P))}`;
      if (st.blocked) spk = `<p>${ok(false)} ${escH(tr('Браузер не даёт играть голоса коллег, пока вы не нажмёте на страницу.'))}</p><div class="flex gap-2">${btn('unlock', 'Включить звук', true)}</div>` + spk;
      if (!ctx.live || !v) {
        const body = `<div class="grid gap-4"><p class="text-gray-600 dark:text-gray-300">${escH(tr('Голос работает в офисе своего проекта. В демо коллег нет — проверить можно только динамики.'))}</p>${sec('Динамики', spk)}</div>`;
        const box = ctx.body();
        const keep = box && box.querySelector('[data-sc-wrap]');
        if (keep) keep.innerHTML = body; else ctx.sheet('Проверка звука', `<div data-sc-wrap>${body}</div>`);
        wire();
        return;
      }
      const d = v.diag();
      // 1. микрофон
      let mic;
      if (d.mic && d.published) mic = `<p>${ok(true)} ${escH(tr(st.talking ? 'Микрофон включён, вас слышат те, кто рядом.' : 'Микрофон на паузе.'))}</p><div class="h-2 rounded-full bg-gray-200 dark:bg-gray-800 overflow-hidden"><div data-sc-level class="h-full w-0 bg-emerald-500 transition-[width] duration-100"></div></div><p class="text-xs text-gray-500">${escH(tr('Скажите что-нибудь — полоска должна двигаться. Не двигается — выбран не тот микрофон или он выключен на гарнитуре.'))}</p>`;
      else if (d.mic) mic = `<p>${ok(null)} ${escH(tr('Микрофон подключается…'))}</p>`;
      else mic = `<p>${ok(null)} ${escH(tr('Микрофон выключен.'))}</p><div class="flex gap-2">${btn('micOn', 'Включить микрофон', true)}</div><details class="text-sm"><summary class="cursor-pointer text-blue-600">${escH(tr('Браузер не даёт микрофон?'))}</summary>${tips(micTips(P, 'denied'))}</details>`;
      // 3. связь
      const path = d.path === 'relay' ? 'через запасной сервер (TURN) — так работает даже в закрытых сетях' : d.path ? 'напрямую' : '';
      let netH;
      if (d.net === 'ok') netH = `<p>${ok(true)} ${escH(tr('Соединение со звуком открыто'))}${path ? `, ${escH(tr(path))}` : ''}.</p>`;
      else if (d.net === 'bad') netH = `<p>${ok(false)} ${escH(tr('Соединение со звуком не открылось.'))}</p><p class="text-xs text-gray-500">${escH(tr('Чаще всего мешает сеть: VPN, строгий рабочий Wi-Fi или слабый мобильный интернет. Попробуйте другую сеть и нажмите «Переподключить».'))}</p><div class="flex gap-2">${btn('reconnect', 'Переподключить', true)}</div>`;
      else netH = `<p>${ok(null)} ${escH(tr('Соединение откроется, когда рядом кто-то заговорит или вы включите микрофон.'))}</p>`;
      if (d.quiet) netH += `<p>${ok(null)} ${escH(tr('Сейчас голос на паузе: «Не беспокоить» или звонок 1 на 1.'))}</p>`;
      // 4. коллеги
      const near = ctx.near();
      const rows = d.peers.filter((p) => near.has(p.uid) || p.mic).map((p) => {
        const l = peerLine(p, ctx.hearsMe(p.uid), d.published && st.talking, (near.get(p.uid) || 0) > 0.01);
        return `<li class="rounded-xl border border-gray-200 dark:border-gray-800 px-3 py-2"><div class="font-medium">${escH(ctx.names(p.uid))}</div><div class="text-xs">${ok(l.me.ok)} ${escH(tr('Вы слышите:'))} ${escH(tr(l.me.text))}</div><div class="text-xs">${ok(l.them.ok)} ${escH(tr('Вас слышно:'))} ${escH(tr(l.them.text))}</div></li>`;
      });
      const peersH = rows.length ? `<ul class="grid gap-1.5">${rows.join('')}</ul>` : `<p class="text-gray-500">${escH(tr('Рядом никого нет. Подойдите к коллеге или зайдите в переговорную.'))}</p>`;
      const bad = d.peers.some((p) => { const l = peerLine(p, ctx.hearsMe(p.uid), d.published && st.talking, (near.get(p.uid) || 0) > 0.01); return l.me.ok === false || l.them.ok === false; });
      const help = bad ? `<p class="text-xs text-gray-500">${escH(tr('Кто-то вас не слышит: попросите его открыть «Проверку звука» у себя — там будет видно, что мешает. Чаще всего это «Включить звук» или разрешение на микрофон.'))}</p>` : '';
      const body = `<div class="grid gap-4">${sec('1. Микрофон', mic)}${sec('2. Динамики', spk)}${sec('3. Связь', netH)}${sec('4. Коллеги рядом', peersH + help)}
        <p class="text-xs text-gray-500">${escH(tr('Голос коллег слышно всем, кто рядом. В переговорной и зале — всем в комнате. В кабинете — только тем, кто внутри.'))}</p></div>`;
      const box = ctx.body();
      const keep = box && box.querySelector('[data-sc-wrap]');
      if (keep) keep.innerHTML = body; else ctx.sheet('Проверка звука', `<div data-sc-wrap>${body}</div>`);
      wire();
      startMeter();
    }

    function wire() {
      const box = ctx.body();
      if (!box) return;
      box.querySelectorAll('[data-sc]').forEach((b) => {
        b.onclick = () => {
          const k = b.dataset.sc;
          if (k === 'beep') {
            if (beep) { beep.pause(); URL.revokeObjectURL(beep.src); }
            beep = new Audio(beepUrl());
            beep.setAttribute('playsinline', '');
            beep.play().then(() => { speakerAns = 'ask'; paint(); }).catch(() => { speakerAns = 'no'; paint(); });
          }
          if (k === 'spkYes') { speakerAns = 'yes'; paint(); }
          if (k === 'spkNo') { speakerAns = 'no'; paint(); }
          if (k === 'micOn' && ctx.voice) ctx.voice.setMode('on').then(paint);
          if (k === 'unlock' && ctx.voice) { ctx.voice.resume(); setTimeout(paint, 300); }
          if (k === 'reconnect' && ctx.voice && ctx.voice.reconnect) { ctx.voice.reconnect(); setTimeout(paint, 1500); }
        };
      });
    }

    function startMeter() {
      const v = ctx.voice;
      const t = v && v.rawMic && v.rawMic();
      if (!t) return;
      if (meter && meter.track === t) return;
      if (meter) { try { meter.ctx.close(); } catch (e) { /* ок */ } }
      try {
        const AC = window.AudioContext || window.webkitAudioContext;
        const ac = new AC();
        ac.resume().catch(() => {});
        const an = ac.createAnalyser(); an.fftSize = 512;
        ac.createMediaStreamSource(new MediaStream([t])).connect(an);
        meter = { ctx: ac, an, track: t, buf: new Float32Array(an.fftSize) };
      } catch (e) { meter = null; }
    }
    function tickMeter() {
      if (!meter) return;
      meter.an.getFloatTimeDomainData(meter.buf);
      let sum = 0;
      for (let i = 0; i < meter.buf.length; i++) sum += meter.buf[i] * meter.buf[i];
      const lv = Math.min(1, Math.sqrt(sum / meter.buf.length) * 8);
      const el = ctx.body() && ctx.body().querySelector('[data-sc-level]');
      if (el) el.style.width = `${Math.round(lv * 100)}%`;
    }

    paint();
    let n = 0;
    timer = setInterval(() => {
      if (!ctx.isOpen()) { stop(); return; }
      tickMeter();
      if (++n % 15 === 0) paint(); // раз в 1,5 с — свежие статусы
    }, 100);
    return { close: stop };
  }

  return Object.assign(api, { open });
});
