// Лёгкий дип-хаус для чилл-зоны. Музыку синтезирует браузер (WebAudio):
// без файлов и без чужих треков. Громкость зависит от того, насколько герой в зоне.
// Вне зоны звук молчит, а аудио-контекст засыпает: нагрузки нет.

const BPM = 120;
const STEP = 60 / BPM / 4; // шестнадцатая
// Am9 – Dm9 – Fmaj7 – Em7, по такту на аккорд (в Гц, от ля малой октавы)
const NOTE = (n) => 440 * Math.pow(2, (n - 69) / 12);
const CHORDS = [
  [57, 60, 64, 67, 71], // Am9
  [50, 57, 60, 64, 65], // Dm9
  [53, 57, 60, 64],     // Fmaj7
  [52, 55, 59, 62],     // Em7
];
const BASS = [45, 38, 41, 40];
const BASS_STEPS = [0, 3, 7, 10, 14];
const HAT_STEPS = [2, 6, 10, 14];
const MAX_VOL = 0.16; // тихий фон: не мешает разговорам в чилл-зоне

export function createChillMusic() {
  let ctx = null, master = null, filter = null, noise = null;
  let timer = null, nextAt = 0, step = 0, vol = 0, want = 0;
  let muted = false;
  try { muted = localStorage.getItem('blocko_office_music') === 'off'; } catch (_) {}

  function init() {
    if (ctx) return true;
    const AC = window.AudioContext || window.webkitAudioContext;
    if (!AC) return false;
    try { ctx = new AC(); } catch (_) { return false; }
    master = ctx.createGain(); master.gain.value = 0;
    // мягкий низкочастотный фильтр: тише и «из-за стены» на краю зоны
    filter = ctx.createBiquadFilter(); filter.type = 'lowpass'; filter.frequency.value = 900;
    filter.connect(master); master.connect(ctx.destination);
    const len = ctx.sampleRate;
    noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
    return true;
  }

  function env(g, t, a, peak, rel) {
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(peak, t + a);
    g.gain.exponentialRampToValueAtTime(0.0001, t + a + rel);
  }

  function kick(t) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.frequency.setValueAtTime(110, t);
    o.frequency.exponentialRampToValueAtTime(42, t + 0.12);
    env(g, t, 0.004, 0.9, 0.32);
    o.connect(g); g.connect(filter); o.start(t); o.stop(t + 0.4);
  }

  function hiss(t, type, freq, peak, rel) {
    const s = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
    s.buffer = noise; f.type = type; f.frequency.value = freq;
    env(g, t, 0.002, peak, rel);
    s.connect(f); f.connect(g); g.connect(master); // хэты мимо фильтра: слышно воздух
    s.start(t, Math.random() * 0.5); s.stop(t + rel + 0.05);
  }

  function bass(t, n) {
    const o = ctx.createOscillator(), g = ctx.createGain();
    o.type = 'triangle'; o.frequency.value = NOTE(n);
    env(g, t, 0.01, 0.35, STEP * 2.2);
    o.connect(g); g.connect(filter); o.start(t); o.stop(t + STEP * 3);
  }

  function pad(t, notes) {
    const len = STEP * 16;
    const g = ctx.createGain(), f = ctx.createBiquadFilter();
    f.type = 'lowpass'; f.frequency.setValueAtTime(500, t);
    f.frequency.linearRampToValueAtTime(1300, t + len * 0.5);
    f.frequency.linearRampToValueAtTime(600, t + len);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.linearRampToValueAtTime(0.06, t + 0.35);
    g.gain.setValueAtTime(0.06, t + len - 0.4);
    g.gain.linearRampToValueAtTime(0.0001, t + len);
    f.connect(g); g.connect(filter);
    for (const n of notes) for (const det of [-6, 6]) {
      const o = ctx.createOscillator();
      o.type = 'sawtooth'; o.frequency.value = NOTE(n); o.detune.value = det;
      o.connect(f); o.start(t); o.stop(t + len + 0.05);
    }
  }

  function schedule() {
    while (nextAt < ctx.currentTime + 0.25) {
      const s = step % 16, bar = Math.floor(step / 16) % 4, t = nextAt;
      if (s % 4 === 0) kick(t);
      if (HAT_STEPS.includes(s)) hiss(t, 'highpass', 7500, 0.12, 0.06);
      if (s === 4 || s === 12) hiss(t, 'bandpass', 1600, 0.1, 0.12);
      if (BASS_STEPS.includes(s)) bass(t, BASS[bar]);
      if (s === 0) pad(t, CHORDS[bar]);
      step++; nextAt += STEP;
    }
  }

  function run(on) {
    if (on && !timer) {
      if (ctx.state === 'suspended') ctx.resume().catch(() => {});
      nextAt = ctx.currentTime + 0.05; step = 0;
      timer = setInterval(schedule, 100);
    } else if (!on && timer) {
      clearInterval(timer); timer = null;
      setTimeout(() => { if (!timer && ctx && ctx.state === 'running') ctx.suspend().catch(() => {}); }, 600);
    }
  }

  // level 0..1 — сколько герой «в зоне». Зовите каждый кадр.
  function update(level, dt) {
    want = muted ? 0 : Math.max(0, Math.min(1, level || 0));
    if (!ctx) { if (want <= 0) return; if (!unlocked || !init()) return; }
    vol += (want - vol) * Math.min(1, (dt || 0.016) * 2.5);
    if (vol < 0.003 && want === 0) { vol = 0; master.gain.value = 0; run(false); return; }
    run(true);
    master.gain.setTargetAtTime(vol * MAX_VOL, ctx.currentTime, 0.05);
    filter.frequency.setTargetAtTime(500 + vol * 3500, ctx.currentTime, 0.1);
  }

  // браузер разрешает звук только после жеста пользователя
  let unlocked = false;
  const unlock = () => { unlocked = true; if (ctx && ctx.state === 'suspended' && timer) ctx.resume().catch(() => {}); };
  for (const ev of ['pointerdown', 'keydown', 'touchstart']) window.addEventListener(ev, unlock, { passive: true });

  return {
    update,
    get muted() { return muted; },
    get playing() { return !!timer && vol > 0.02; },
    setMuted(v) {
      muted = !!v;
      try { localStorage.setItem('blocko_office_music', muted ? 'off' : 'on'); } catch (_) {}
    },
  };
}
