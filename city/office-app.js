// Blocko Office — виртуальный офис команды: бизнес-центр, лобби с ресепшеном, лифт и офис проекта на втором этаже.
// Камера только от 3-го и от 1-го лица. Кто «в работе», тот приходит через ресепшен и лифт и садится за стол;
// закончил — уходит тем же путём. Офис только читает данные Blocko и никак не меняет доски и задачи.
import { THREE, buildOfficeWorld, labelSprite } from './office-world.js';
import { makePerson, setPersonName, setPersonBadge, setPersonLook, animatePerson, setBlobShadows } from './city-person.js';
import { connectRoom, demoRoom } from './city-net.js';
import { buildRoom, screenTextures } from './city-rooms.js';
import { initDrawers } from './office-drawers.js';
import { createChillMusic } from './chill-music.js';
import { createScreenVideo } from './screen-video.js';
import * as ML from './meet-logic.js';
const SCREEN = screenTextures(); // заставка Blocko и доска на экранах компьютеров
const MUSIC = createChillMusic(); // лёгкий дип-хаус: слышно только в чилл-зоне

const Office = window.BlockoCityOffice;
const Look = window.BlockoCityLook;
const $ = (id) => document.getElementById(id);
const esc = (s) => (window.BlockoSec ? window.BlockoSec.esc(s) : String(s == null ? '' : s).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`));
const params = new URLSearchParams(location.search);
// Гость по ссылке приглашения: настоящая комната и голос этажа, но данные — пример (данные проекта видят только сотрудники)
const GUEST_CODE = String(params.get('guest') || '').trim();
const GUEST = /^[A-Za-z0-9_-]{20,64}$/.test(GUEST_CODE);
const DEMO = params.has('demo') || GUEST;
const LIVE = !DEMO || GUEST; // есть онлайн-комната, голос и показ
// предпросмотр: ?newyear=preview — новогоднее оформление сейчас, вне сезона; ?evening=1 — небо и огни как в 8 вечера.
// Только у того, кто открыл ссылку, и только пока открыта страница
const NY_PREVIEW = params.get('newyear') === 'preview';
const EVENING_PREVIEW = params.get('evening') === '1';
const HIDE_CARD_KEY = 'blocko_city_hide_card';
const BOARDS_KEY = 'blocko_city_boards';
const CAM_KEY = 'blocko_office_cam';
const WALK_SPEED = 4; // м/с, герой
const RUN_SPEED = 7; // м/с, с зажатым Shift
const PEOPLE_SPEED = 3; // м/с, коллеги по пути в офис и обратно
const icons = () => window.lucide && window.lucide.createIcons();

// ---------- сцена ----------
const canvas = $('cityCanvas');
const VIDEO = createScreenVideo(THREE, canvas); // видео YouTube на большом экране
const PLASMA = createScreenVideo(THREE, canvas); // и на плазме в кабинете руководителя
const RELAX = createScreenVideo(THREE, canvas); // и на релакс-экране в чилл-зоне
let drawers = null; // шапка со шторками (office-drawers.js), появляется с первым проектом
const coarse = matchMedia('(pointer: coarse)').matches;
// Графика: «Минимум», «Средне», «Максимум» или «Авто» (по умолчанию). Меняет чёткость картинки и тени.
// Рабочее — экраны, видео, показ, слайды — всегда в полном качестве: это свои текстуры, они не зависят от уровня
const GFX_KEY = 'blocko_gfx';
const GFX = {
  low: { pr: 1, shadows: false, map: 0 },
  mid: { pr: 1.25, shadows: true, map: 1024 },
  high: { pr: 2, shadows: true, map: 2048 },
};
const gfxPref = () => { try { const v = localStorage.getItem(GFX_KEY); return GFX[v] ? v : 'auto'; } catch (e) { return 'auto'; } };
let gfxLevel = gfxPref() === 'auto' ? (coarse ? 'mid' : 'high') : gfxPref();
if (window.__officeNo3d) throw new Error('Браузер не запускает 3D');
let renderer;
try {
  renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: gfxLevel !== 'low' && (!coarse || devicePixelRatio < 2), powerPreference: 'high-performance' });
} catch (e) {
  if (window.BlockoOfficeFail) window.BlockoOfficeFail('Не получилось запустить 3D.', 'Включите аппаратное ускорение в настройках браузера или откройте офис в свежем Chrome, Edge или Safari.');
  throw e;
}
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.localClippingEnabled = true; // разрез здания выше этажа, где герой
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(60, 1, 0.1, 1100);
const hemi = new THREE.HemisphereLight(0xffffff, 0x9fae94, 0.8);
const sun = new THREE.DirectionalLight(0xfff3df, 1.6);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
const SHADOW_SPAN = 34;
Object.assign(sun.shadow.camera, { left: -SHADOW_SPAN, right: SHADOW_SPAN, top: SHADOW_SPAN, bottom: -SHADOW_SPAN, near: 1, far: 220 });
// свет ламп в помещении: вечером и ночью внутри светло, снаружи — лишь отсвет
const roomLight = new THREE.HemisphereLight(0xfff1dc, 0xa8a29e, 0);
scene.add(hemi, sun, sun.target, roomLight);
const GFX_NOTE = {
  low: 'Сейчас минимум: без теней и попроще картинка — плавнее на слабых устройствах и меньше нагрузки во время созвонов.',
  mid: 'Сейчас средне: мягкие тени попроще и чуть меньше чёткость.',
  high: 'Сейчас максимум: чёткая картинка и подробные тени.',
};
/** Выбор в настройках: уровень или «Авто»; запоминаем на этом устройстве */
function setGfx(pref) {
  try { if (pref === 'auto') localStorage.removeItem(GFX_KEY); else localStorage.setItem(GFX_KEY, pref); } catch (e) { /* ок */ }
  GFX_AUTO.drops = 0; GFX_AUTO.acc = 0; GFX_AUTO.n = 0;
  applyGfx(pref === 'auto' ? (coarse ? 'mid' : 'high') : pref);
}
// Авто: если долго меньше ~30 кадров в секунду — снижаем на ступень (не чаще раза в 20 секунд, не ниже минимума)
const GFX_AUTO = { acc: 0, n: 0, drops: 0, wait: 8 };
function watchFps(dt) {
  if (gfxPref() !== 'auto' || gfxLevel === 'low' || document.hidden) return;
  if (GFX_AUTO.wait > 0) { GFX_AUTO.wait -= dt; return; } // первые секунды — загрузка, не меряем
  GFX_AUTO.acc += dt; GFX_AUTO.n += 1;
  if (GFX_AUTO.acc < 6) return;
  const fps = GFX_AUTO.n / GFX_AUTO.acc;
  GFX_AUTO.acc = 0; GFX_AUTO.n = 0;
  if (fps >= 30) return;
  applyGfx(gfxLevel === 'high' ? 'mid' : 'low');
  GFX_AUTO.drops += 1; GFX_AUTO.wait = 20;
  if (GFX_AUTO.drops === 1) toast(tr('Офис подтормаживал — графика стала проще. Настроить: «Мой герой» → «Профиль» → «Графика».'));
}
/** Применить уровень графики на лету: чёткость, тени и их размер, пятно-тень под героями, если теней нет */
function applyGfx(level) {
  const g = GFX[level] || GFX.high;
  gfxLevel = GFX[level] ? level : 'high';
  renderer.setPixelRatio(Math.min(devicePixelRatio, g.pr));
  renderer.shadowMap.enabled = g.shadows;
  sun.castShadow = g.shadows; // меняет набор света — шейдеры пересоберутся сами
  if (g.map && sun.shadow.mapSize.x !== g.map) {
    sun.shadow.mapSize.set(g.map, g.map);
    if (sun.shadow.map) { sun.shadow.map.dispose(); sun.shadow.map = null; }
  }
  setBlobShadows(!g.shadows);
}
applyGfx(gfxLevel);
scene.fog = new THREE.Fog(0xdbeafe, 220, 720); // дымка: дальние башни и горы мягко тают

// Небо: купол с плавным переходом от горизонта к зениту, всегда вокруг камеры
const skyUni = { top: { value: new THREE.Color(0x60a5fa) }, bottom: { value: new THREE.Color(0xe0f2fe) } };
const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(900, 32, 16),
  new THREE.ShaderMaterial({
    uniforms: skyUni, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying float vH; void main(){ vH = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying float vH; void main(){ gl_FragColor = vec4(mix(bottom, top, smoothstep(0.0, 0.55, vH)), 1.0);' + '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  }),
);
skyDome.renderOrder = -1;
skyDome.frustumCulled = false;
scene.add(skyDome);
// Мягкие отражения на стекле и металле: из того же неба, считаются один раз
{
  const envScene = new THREE.Scene();
  const envSky = skyDome.clone(); envSky.material = skyDome.material.clone();
  envSky.material.uniforms = { top: { value: new THREE.Color(0x93c5fd) }, bottom: { value: new THREE.Color(0xd4d4d8) } };
  envScene.add(envSky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
}

const world = buildOfficeWorld(scene);
const tower = world.tower;

function resize() {
  const w = innerWidth, h = innerHeight;
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.updateProjectionMatrix();
}
addEventListener('resize', resize);
resize();

// ---------- состояние ----------
const S = {
  uid: null, name: 'Вы', boardId: null, board: null, boards: [], live: false,
  cam: 'third', me: null, pos: { x: 0, z: 0 }, rot: 0, moving: false,
  people: new Map(), // uid → {name, status, mesh, live, target, pres, walk}
  presLoaded: false,
  office: null, room: null, myDesk: null, locks: {}, seats: 3, seating: new Map(), tabs: [], screenTab: 0, letIn: {}, letGuests: {}, invite: null, meets: [],
  placeKey: '', placeHidden: '', prefs: { noUrgent: false },
  cards: [], cardsUnsub: null, screenTimer: null,
  level: 0, // 0 — площадь и лобби, дальше — этаж офиса текущего проекта (у каждого проекта свой)
  look: null, atPc: false,
};
const room = { api: null };

// ---------- голос рядом (этап 6): city-voice.js ----------
const BV = window.BlockoVoice || null;
let voice = null;
let voiceAcc = 0;
const MIC_TITLE = {
  off: 'Микрофон выключен. Нажмите — включить, или держите V и говорите',
  ptt: 'Говорю, пока держу V. Нажмите — микрофон включён всё время',
  on: 'Микрофон включён: вас слышат те, кто рядом. Нажмите — выключить',
};
function paintMic(st) {
  const b = $('cityMic');
  if (!b) return;
  const un = $('cityAudioUnlock');
  if (un) { un.classList.toggle('hidden', !(st && st.blocked)); un.classList.toggle('flex', !!(st && st.blocked)); }
  b.classList.toggle('is-warn', !!(st && (st.blocked || st.net === 'bad')));
  const on = st && st.talking;
  const ready = st && st.mode !== 'off';
  b.classList.toggle('is-on', !!on);
  b.classList.toggle('is-muted', !!(st && st.muted));
  b.title = st && st.muted ? 'Голос на паузе: «Не беспокоить» или звонок' : MIC_TITLE[(st && st.mode) || 'off'];
  b.setAttribute('aria-label', b.title);
  b.innerHTML = `<i data-lucide="${ready ? 'mic' : 'mic-off'}" class="w-5 h-5"></i>`;
  icons();
}
function closeVoice() { if (voice) { voice.close(); voice = null; } paintMic(null); }
function makeVoice() {
  closeVoice();
  if (!LIVE || !BV || !BV.create || !S.boardId || !S.uid) return;
  voice = BV.create({
    scope: `b:${S.boardId}`, uid: S.uid,
    announce: (v) => { if (room.api && S.live) room.api.send({ t: 'voice', ...v }); },
    onState: paintMic,
    // микрофон не дали или он занят — сразу окно проверки с инструкцией под устройство
    onError: (text, why) => { toast(text); if (why && why !== 'other') openSoundCheck(); },
    // соединение показа или камеры открылось заново (сбой сети или описания) — сообщаем новый адрес
    onSession: (kind, sid) => mediaMoved(kind, sid),
  });
  paintMic(voice.state());
}
/** Свой показ или камера переехали в новое соединение: остальные узнают новый адрес и подключатся сами */
function mediaMoved(kind, sid) {
  if (kind === 'screen' && S.myShow) { S.myShow.sid = sid; room.api && room.api.send({ t: 'show', room: S.myShow.room, kind: S.myShow.kind, sid }); }
  if (kind === 'cam' && S.myFace) { S.myFace.sid = sid; sendFace(S.myFace); }
}
// ---------- проверка звука: city/sound-check.js ----------
S.heardBy = new Map(); // uid → Set: от кого у коллеги реально идёт звук
let soundCheck = null, hearAcc = 0, hearSent = '', hearAt = 0;
function openSoundCheck() {
  const SC = window.BlockoSoundCheck;
  if (!SC) return;
  if (soundCheck) soundCheck.close();
  closeHelp();
  soundCheck = SC.open({
    voice, live: LIVE, guest: GUEST,
    sheet: openSheet, body: () => $('citySheetBody'),
    isOpen: () => !$('citySheet').classList.contains('hidden') && !!$('citySheetBody').querySelector('[data-sc-wrap],[data-sc]'),
    names: (uid) => personName(uid),
    near: () => (voice ? voiceGains() : new Map()),
    hearsMe: (uid) => (S.heardBy.has(uid) ? S.heardBy.get(uid).has(S.uid) : null),
  });
}
/** Кого я слышу — коллегам, чтобы говорящий видел, доходит ли его голос */
function sendHearing(dt) {
  hearAcc += dt;
  if (hearAcc < 1.5 || !voice || !room.api || !S.live) return;
  hearAcc = 0;
  const ids = voice.hearing().sort();
  const key = ids.join(',');
  const now = Date.now();
  if (key === hearSent && now - hearAt < 10000) return;
  hearSent = key; hearAt = now;
  room.api.send({ t: 'hear', ids });
}
function toggleMic() {
  if (!LIVE) { toast('В демо голоса нет. В своём проекте коллеги рядом слышат друг друга.'); return; }
  if (!voice) { toast('Голос подключится, когда вы войдёте в офис проекта.'); return; }
  voice.setMode(voice.mode() === 'on' ? 'off' : 'on');
}
/** Кого и как громко слышно: расстояние, этаж и стены переговорной, зала и кабинета */
function voiceGains() {
  const gains = new Map();
  const r = S.office;
  const roomOf = (lv, x, z) => (lv > 0 && r ? BV.roomAt(r.plan, x - r.x, z - r.z) : null);
  const myLv = S.level > 0 ? 1 : 0;
  const myRoom = roomOf(myLv, S.pos.x, S.pos.z);
  for (const p of S.people.values()) {
    // слышно по месту, а не по тому, видно ли человека: из-за стекла или угла — тоже
    if (!p.live || !p.target) continue;
    const lv = localLevel(p.target.l) > 0 ? 1 : 0;
    const x = p.target.x, z = p.target.z;
    gains.set(p.uid, BV.gain({ d: Math.hypot(x - S.pos.x, z - S.pos.z), levelA: myLv, levelB: lv, roomA: myRoom, roomB: roomOf(lv, x, z) }));
  }
  return gains;
}
function updateVoice(dt) {
  if (!voice) return;
  voiceAcc += dt;
  if (voiceAcc < 0.2) return;
  voiceAcc = 0;
  const dc = window.BlockoDirectCall;
  voice.setQuiet(!!((BS && BS.quiet && BS.quiet()) || (dc && dc.busy && dc.busy())));
  voice.update(voiceGains());
  sendHearing(0.2);
}

// ---------- герой ----------
const lookKey = () => `blocko_city_look_${S.uid || 'demo'}`;
function loadLook() {
  try { const v = JSON.parse(localStorage.getItem(lookKey()) || 'null'); S.look = Array.isArray(v) ? Look.normLook(v, S.uid || 'me') : null; } catch (e) { S.look = null; }
}
function applyMyLook(look) {
  S.look = Look.normLook(look, S.uid || 'me');
  try { localStorage.setItem(lookKey(), JSON.stringify(S.look)); } catch (e) { /* ок */ }
  if (S.me) setPersonLook(S.me, S.look);
}

function spawnMe() {
  if (S.me) scene.remove(S.me);
  loadLook();
  S.me = makePerson(S.uid || 'me', '', S.look);
  S.pos = { x: tower.door.x, z: tower.door.z + 4 };
  S.level = 0;
  S.rot = Math.PI; // лицом ко входу
  S.me.position.set(S.pos.x, 0, S.pos.z);
  S.me.rotation.y = S.rot;
  scene.add(S.me);
  cam.yaw = S.rot + Math.PI;
  applyCam();
}

// ---------- ввод ----------
const keys = new Set();
const stick = { x: 0, y: 0 };
addEventListener('keydown', (e) => {
  if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  // за игровым столиком клавиши — игре: герой не ходит, Esc встаёт из-за столика
  if (gamesUi && gamesUi.isOpen() && gamesUi.key(e)) { e.preventDefault(); return; }
  keys.add(e.code);
  if (e.code === 'KeyC') toggleCam();
  if (e.code === 'KeyV' && !e.repeat && voice) voice.hold(true);
  if (e.code === 'KeyE') { const b = $('cityPlaceActions').querySelector('.is-main'); if (b && !b.disabled) b.click(); }
  if (e.code === 'Escape') {
    // сначала окно инструмента и режим «всё спрятано», потом окна офиса; если окон нет — прячем или возвращаем подсказку у места
    if (drawers && drawers.escape()) return;
    const open = !$('citySheet').classList.contains('hidden') || !$('cityPc').classList.contains('hidden') || !$('cityHelp').classList.contains('hidden');
    if (open) { closeSheet(); closePc(); if (!$('cityHelp').classList.contains('hidden')) closeHelp(); } else togglePlace();
  }
});
addEventListener('keyup', (e) => { keys.delete(e.code); if (e.code === 'KeyV' && voice) voice.hold(false); });
addEventListener('blur', () => { keys.clear(); if (voice) voice.hold(false); });

{
  const el = $('cityStick'), knob = el.firstElementChild;
  let id = null;
  const move = (e) => {
    const r = el.getBoundingClientRect();
    let dx = (e.clientX - (r.left + r.width / 2)) / (r.width / 2);
    let dy = (e.clientY - (r.top + r.height / 2)) / (r.height / 2);
    const len = Math.hypot(dx, dy);
    if (len > 1) { dx /= len; dy /= len; }
    stick.x = dx; stick.y = dy;
    knob.style.transform = `translate(${dx * 32}px, ${dy * 32}px)`;
  };
  el.addEventListener('pointerdown', (e) => { id = e.pointerId; el.setPointerCapture(id); move(e); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
  const end = () => { id = null; stick.x = 0; stick.y = 0; knob.style.transform = ''; };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

// ---------- камера: только от 3-го и от 1-го лица ----------
// yaw — куда смотрит камера (вперёд — направление (−sin yaw, −cos yaw)); pitch — наклон вниз
const cam = { yaw: 0, pitch: 0.35, dist: 7, look: 0.05, manualUntil: 0 };
const CAM_NAMES = { third: 'Камера от 3-го лица', first: 'Камера от 1-го лица' };
const indoors = () => S.level > 0 || tower.inside(S.pos);
/** Наклон и отдаление от 3-го лица: в помещении камера ближе, чтобы было видно комнату */
const pitchLimits = () => (indoors() ? [-0.15, 1.2] : [0.02, 1.25]);
const distLimits = () => (indoors() ? [2.2, 12] : [3, 26]);
const LOOK_LIMITS = [-1.1, 1.2]; // от 1-го лица: вверх и вниз
/** Осмотреться мышью без нажатия (режим «всё спрятано», мышь захвачена) */
function lookBy(dx, dy) {
  cam.manualUntil = performance.now() + 2500;
  cam.yaw -= dx * 0.004;
  if (S.cam === 'first') cam.look = Math.max(LOOK_LIMITS[0], Math.min(LOOK_LIMITS[1], cam.look + dy * 0.003));
  else { const [lo, hi] = pitchLimits(); cam.pitch = Math.max(lo, Math.min(hi, cam.pitch + dy * 0.003)); }
}

function applyCam() {
  if (S.me) S.me.visible = S.cam !== 'first';
  const icon = S.cam === 'first' ? 'eye' : 'user-round';
  $('cityCam').innerHTML = `<i data-lucide="${icon}" class="w-5 h-5"></i>`;
  $('cityCam').title = `${CAM_NAMES[S.cam]}. Переключить: C`;
  icons();
}
function toggleCam() {
  S.cam = S.cam === 'first' ? 'third' : 'first';
  if (S.cam === 'first') { cam.yaw = S.rot + Math.PI; cam.look = 0.05; }
  try { localStorage.setItem(CAM_KEY, S.cam); } catch (e) { /* ок */ }
  applyCam();
  toast(CAM_NAMES[S.cam]);
}
try { if (localStorage.getItem(CAM_KEY) === 'first') S.cam = 'first'; } catch (e) { /* ок */ }

{
  const ptrs = new Map();
  let pinch = 0;
  canvas.addEventListener('pointerdown', (e) => { ptrs.set(e.pointerId, { x: e.clientX, y: e.clientY }); pinch = 0; canvas.focus(); });
  const up = (e) => { ptrs.delete(e.pointerId); pinch = 0; };
  addEventListener('pointerup', up);
  addEventListener('pointercancel', up);
  addEventListener('pointermove', (e) => {
    const prev = ptrs.get(e.pointerId);
    if (!prev) return;
    const cur = { x: e.clientX, y: e.clientY };
    ptrs.set(e.pointerId, cur);
    cam.manualUntil = performance.now() + 2500;
    if (ptrs.size >= 2) {
      // два пальца — приблизить или отдалить (от 3-го лица)
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch && S.cam === 'third') { const [lo, hi] = distLimits(); cam.dist = Math.max(lo, Math.min(hi, cam.dist * (pinch / d))); }
      pinch = d;
      return;
    }
    cam.yaw -= (cur.x - prev.x) * 0.006;
    if (S.cam === 'first') cam.look = Math.max(LOOK_LIMITS[0], Math.min(LOOK_LIMITS[1], cam.look + (cur.y - prev.y) * 0.004));
    else { const [lo, hi] = pitchLimits(); cam.pitch = Math.max(lo, Math.min(hi, cam.pitch + (cur.y - prev.y) * 0.004)); }
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    if (S.cam !== 'third') return;
    const [lo, hi] = distLimits();
    cam.dist = Math.max(lo, Math.min(hi, cam.dist * (e.deltaY > 0 ? 1.1 : 0.9)));
  }, { passive: false });
}

const camPos = new THREE.Vector3();
let camReady = false;

// ---------- подлёт к монитору ----------
// Сели за компьютер: камера плавно подъезжает к монитору, экран Blocko раскрывается почти на весь экран.
// Встали: камера так же плавно возвращается. pcFly.w — 0 обычная камера, 1 — у монитора.
const pcFly = { w: 0, shown: false };
const pcV = { a: new THREE.Vector3(), b: new THREE.Vector3(), la: new THREE.Vector3(), lb: new THREE.Vector3(), d: new THREE.Vector3() };
const REDUCED = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
function monitorPose(d, out, look) {
  const m = d.mon || { x: d.x, z: d.z };
  const fx = Math.sin(d.face || 0), fz = Math.cos(d.face || 0);
  const t = Math.tan((camera.fov * Math.PI) / 360);
  // монитор 0.82 × 0.48 м: отходим ровно настолько, чтобы он занял почти весь кадр
  const dist = Math.max(0.26 / t, 0.43 / (t * Math.max(0.5, camera.aspect)));
  look.set(m.x, d.y + 1.25, m.z);
  out.set(m.x - fx * dist, d.y + 1.27, m.z - fz * dist);
}
function updateCamera(dt) {
  updateCameraBase(dt);
  const d = S.myDesk && S.myDesk.desk;
  const want = S.atPc && d && !REDUCED ? 1 : 0;
  pcFly.w += Math.sign(want - pcFly.w) * Math.min(Math.abs(want - pcFly.w), dt / (want ? 0.75 : 0.55));
  if (S.atPc && !pcFly.shown && (want === 0 || pcFly.w >= 1)) { pcFly.shown = true; pcFlyEnd(); $('cityPc').classList.add('is-open'); }
  else if ($('cityPc').classList.contains('is-flying')) pcFlyFrame(d);
  // камера проходит мимо головы героя: пока она у монитора, своего героя не рисуем
  const hide = pcFly.w > 0.3 || (S.cam === 'first' && !S.editing);
  if (S.me && S.me.visible === hide) S.me.visible = !hide;
  if (pcFly.w <= 0 || !d) return;
  const k = pcFly.w * pcFly.w * (3 - 2 * pcFly.w); // плавно в начале и в конце
  camera.getWorldDirection(pcV.d);
  pcV.a.copy(camera.position); pcV.la.copy(camera.position).addScaledVector(pcV.d, 2);
  monitorPose(d, pcV.b, pcV.lb);
  camera.position.lerpVectors(pcV.a, pcV.b, k);
  camera.lookAt(pcV.la.lerp(pcV.lb, k));
}
// Экран компьютера во время подлёта: панель стоит ровно на месте монитора в кадре и растёт вместе с ним,
// а под конец плавно доходит до своего места на весь экран. Загрузка страницы видна уже на мониторе.
const pcCorner = new THREE.Vector3();
function monitorRect(d) {
  const m = d.mon || { x: d.x, z: d.z };
  const fx = Math.sin(d.face || 0), fz = Math.cos(d.face || 0);
  const hw = 0.405, hh = 0.2275, cy = d.y + 1.25; // экран монитора 0,81 × 0,455 м
  let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
  for (const [sx, sy] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
    pcCorner.set(m.x + fz * hw * sx, cy + hh * sy, m.z - fx * hw * sx).project(camera);
    if (pcCorner.z > 1 || pcCorner.z < -1) return null; // монитор за камерой
    const px = ((pcCorner.x + 1) / 2) * innerWidth, py = ((1 - pcCorner.y) / 2) * innerHeight;
    x0 = Math.min(x0, px); x1 = Math.max(x1, px); y0 = Math.min(y0, py); y1 = Math.max(y1, py);
  }
  return { x: x0, y: y0, w: Math.max(1, x1 - x0), h: Math.max(1, y1 - y0) };
}
function pcFlyFrame(d) {
  const panel = document.querySelector('#cityPc .city-pc-panel');
  if (!panel) return;
  if (!d || pcFly.w <= 0) {
    // долетели обратно (или стола уже нет): экран прячется, на мониторе снова заставка
    panel.style.opacity = '0';
    if (!S.atPc) pcFlyEnd(true);
    return;
  }
  const F = { x: panel.offsetLeft, y: panel.offsetTop, w: panel.offsetWidth || 1, h: panel.offsetHeight || 1 };
  const r = monitorRect(d) || F;
  // последние 15% пути — доводка до места на весь экран, чтобы в конце не было скачка кадра
  const e = Math.max(0, Math.min(1, (pcFly.w - 0.85) / 0.15)), k = e * e * (3 - 2 * e);
  const x = r.x + (F.x - r.x) * k, y = r.y + (F.y - r.y) * k, w = r.w + (F.w - r.w) * k, h = r.h + (F.h - r.h) * k;
  panel.style.transform = `translate(${(x - F.x).toFixed(2)}px, ${(y - F.y).toFixed(2)}px) scale(${(w / F.w).toFixed(4)}, ${(h / F.h).toFixed(4)})`;
  // сначала монитор прикрыт героем: экран проявляется за первую треть пути
  panel.style.opacity = String(Math.min(1, pcFly.w / 0.3));
}
function pcFlyEnd(hide) {
  const pc = $('cityPc'), panel = pc.querySelector('.city-pc-panel');
  pc.classList.remove('is-flying');
  if (panel) { panel.style.transform = ''; panel.style.opacity = ''; }
  if (hide) pc.classList.add('hidden');
}
function updateCameraBase(dt) {
  const p = S.me.position;
  // только для проверки демо из консоли: неподвижная камера { pos: [x, y, z], at: [x, y, z] }
  if (S.debugCam) { camera.position.set(...S.debugCam.pos); camera.lookAt(...S.debugCam.at); return; }
  if (S.cam === 'first' && !S.editing) {
    // глаза героя: чуть выше середины головы
    const eye = p.y + (S.atPc ? 1.25 : 1.62);
    const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
    camera.position.set(p.x, eye, p.z);
    camera.lookAt(p.x + fx * Math.cos(cam.look), eye - Math.sin(cam.look), p.z + fz * Math.cos(cam.look));
    camReady = false;
    return;
  }
  if (S.editing) {
    // редактор героя: камера плавно встаёт перед ним, ближе и ниже — видно лицо и одежду
    const k = Math.min(1, dt * 4);
    if (performance.now() > cam.manualUntil) { let d = S.rot - cam.yaw; d = Math.atan2(Math.sin(d), Math.cos(d)); cam.yaw += d * k; }
    cam.dist += (3.4 - cam.dist) * k;
    cam.pitch += (0.12 - cam.pitch) * k;
  } else if (performance.now() > cam.manualUntil && S.follow) {
    const target = S.rot + Math.PI;
    let d = target - cam.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    cam.yaw += d * Math.min(1, dt * 2.5);
  }
  const [plo, phi] = pitchLimits(), [dlo, dhi] = distLimits();
  cam.pitch = Math.max(plo, Math.min(phi, cam.pitch));
  cam.dist = Math.max(dlo, Math.min(dhi, cam.dist));
  const h = Math.sin(cam.pitch) * cam.dist, r = Math.cos(cam.pitch) * cam.dist;
  const ox = p.x, oy = p.y + 1.5, oz = p.z;
  const want = new THREE.Vector3(ox + Math.sin(cam.yaw) * r, Math.max(p.y + 0.35, oy + h + 0.3), oz + Math.cos(cam.yaw) * r);
  // стена между героем и камерой: камера подходит ближе, а не смотрит сквозь стену
  const hit = camHit(ox, oz, want.x, want.z);
  if (hit < 1) want.set(ox + (want.x - ox) * hit, oy + (want.y - oy) * Math.max(hit, 0.35), oz + (want.z - oz) * hit);
  const toHero = (v) => Math.hypot(v.x - ox, v.z - oz);
  if (!camReady || camPos.distanceTo(want) > 20) camPos.copy(want);
  else if (hit < 1 && toHero(want) < toHero(camPos)) camPos.lerp(want, Math.min(1, dt * 30)); // от стены — сразу
  else camPos.lerp(want, Math.min(1, dt * 12));
  camReady = true;
  camera.position.copy(camPos);
  // в редакторе панель справа: герой смещается влево, чтобы его не закрывало
  const side = S.editing && !coarse ? 0.85 : 0;
  camera.lookAt(ox + Math.cos(cam.yaw) * side, S.editing ? oy - 0.35 : oy, oz - Math.sin(cam.yaw) * side);
}

/**
 * Доля пути от героя до камеры, которую можно пройти, не задев высокую стену (1 — стен нет).
 * Учитываются только стены (tall), а не мебель: над диваном камера пролетает.
 */
function camHit(ox, oz, tx, tz) {
  const lv = S.level, m = 0.3, dx = tx - ox, dz = tz - oz;
  let best = 1;
  for (const w of world.walls) {
    if (!w.tall || (w.lv || 0) !== lv) continue;
    const x1 = w.x1 - m, x2 = w.x2 + m, z1 = w.z1 - m, z2 = w.z2 + m;
    if (ox > x1 && ox < x2 && oz > z1 && oz < z2) continue; // герой сам у стены: не прижимать камеру
    let t0 = 0, t1 = 1;
    for (const [o, d, lo, hi] of [[ox, dx, x1, x2], [oz, dz, z1, z2]]) {
      if (Math.abs(d) < 1e-6) { if (o < lo || o > hi) { t0 = 2; break; } continue; }
      let a = (lo - o) / d, b = (hi - o) / d;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) break;
    }
    if (t0 <= t1 && t0 < best) best = t0;
  }
  // у входа в здание: камера остаётся по ту же сторону стекла, что и герой, а не смотрит сквозь рамы двери
  if (lv === 0) {
    const len = Math.hypot(dx, dz) || 1;
    const heroIn = tower.inside({ x: ox, z: oz });
    const at = (t) => tower.inside({ x: ox + dx * t, z: oz + dz * t });
    if (at(best) !== heroIn) {
      let lo = 0, hi = best;
      for (let i = 0; i < 12; i++) { const mid = (lo + hi) / 2; if (at(mid) === heroIn) lo = mid; else hi = mid; }
      best = Math.max(0, lo - 0.6 / len);
    }
  }
  return Math.max(0.12, best - 0.03);
}

// ---------- движение ----------
function blocked(x, z, r) {
  const lv = S.level;
  for (const w of world.walls) if (!w.off && (w.lv || 0) === lv && x + r > w.x1 && x - r < w.x2 && z + r > w.z1 && z - r < w.z2) return true;
  return false;
}
const floorAt = (l) => (l ? Office.levelY(l) : 0);
/** По сети этаж передаётся как «лобби» (0) или «офис этого проекта» (1): у каждого свой порядок этажей */
const netLevel = (l) => (l > 0 ? 1 : 0);
const localLevel = (l) => (l > 0 && S.office ? S.office.level : 0);

/** Разрез: в здании всё выше этажа героя срезается, чтобы было видно, где он стоит */
function updateCut() {
  const up = S.level > 0;
  // на этаже офиса башни не видно: свой фасад этажа и город за окнами
  if (tower.group && tower.group.visible === up) tower.group.visible = !up;
  tower.setCut(!up && tower.inside(S.pos) ? tower.cutFor(S.level) : Infinity);
}

let lastSent = 0, wasMoving = false;
const POUF_TURN = 2.2; // рад/с: поворот на пуфе стрелками
function updateMe(dt, now) {
  let ix = 0, iz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iz += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iz -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  ix += stick.x; iz -= stick.y;
  // на круглом пуфе ← → (A D, джойстик вбок) поворачивают героя на месте, а не поднимают
  if (S.sitting && S.sitting.kind === 'pouf' && Math.abs(ix) > 0.05) {
    const turn = Math.max(-1, Math.min(1, ix)) * POUF_TURN * dt;
    S.rot -= turn; cam.yaw -= turn; S.me.rotation.y = S.rot;
    ix = 0;
    if (now - lastSent > 250) { lastSent = now; sendPos(); }
    S.turning = true;
  } else if (S.turning) { S.turning = false; sendPos(); }
  let vx = 0, vz = 0;
  if (ix || iz) {
    const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
    const rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
    vx = fx * iz + rx * ix; vz = fz * iz + rz * ix;
    const len = Math.hypot(vx, vz);
    if (len > 1) { vx /= len; vz /= len; }
  }
  const moving = Math.hypot(vx, vz) > 0.05;
  S.moving = moving;
  // Камера догоняет героя только когда он идёт вперёд: шаг вбок или назад не крутит её по кругу
  S.follow = moving && iz > 0.1 && Math.abs(ix) <= iz * 0.6;
  const running = keys.has('ShiftLeft') || keys.has('ShiftRight');
  const speed = running ? RUN_SPEED : WALK_SPEED;
  const was = { x: S.pos.x, z: S.pos.z };
  if (moving && S.sitting) standUp();
  if (moving) {
    // в здании герой «тоньше»: проходит в двери и между мебелью
    const r = indoors() ? 0.3 : 0.5;
    const nx = S.pos.x + vx * speed * dt, nz = S.pos.z + vz * speed * dt;
    if (!blocked(nx, S.pos.z, r)) S.pos.x = nx;
    if (!blocked(S.pos.x, nz, r)) S.pos.z = nz;
    if (S.cam === 'third' || S.editing) S.rot = Math.atan2(vx, vz);
  }
  if (S.cam === 'first' && !S.editing) S.rot = cam.yaw + Math.PI; // от 1-го лица герой смотрит туда же, куда камера
  S.me.position.set(S.pos.x, floorAt(S.level), S.pos.z);
  let d = S.rot - S.me.rotation.y;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  S.me.rotation.y += d * Math.min(1, dt * 10);
  // шаг героя — по тому, сколько он реально прошёл (у стены не «бежит на месте»)
  const went = dt > 0 ? Math.hypot(S.pos.x - was.x, S.pos.z - was.z) / dt : 0;
  animatePerson(S.me, now / 1000, S.sitting ? (S.sitting.kind === 'desk' ? 'sit' : 'rest') : (moving && went > 0.3 ? 'walk' : 'idle'), { speed: went });
  // свой статус — в шапке (кнопка статуса), над своей головой его не рисуем: он для окружающих
  if (S.me && S.me.userData.badgeKey) setPersonBadge(S.me, '', false);
  // В комнату — только пока двигаемся, ~4 раза в секунду, и один раз при остановке
  if ((moving && now - lastSent > 250) || (!moving && wasMoving)) {
    lastSent = now;
    sendPos();
  }
  wasMoving = moving;
}

/** Где герой: зона этажа (кабинет, переговорная, зал, общее) или лобби. Сменил — показать свою зону и сказать серверу */
function updateZone() {
  const r = S.room;
  const z = r && r.setZone ? r.zoneOf(S.pos.x, S.pos.z) : 'lobby';
  if (z === S.zone && r === S.zoneRoom) return;
  S.zone = z; S.zoneRoom = r;
  if (r && r.setZone) r.setZone(z);
  // вышли из комнаты, которую закрыли изнутри, — замок снимается (сервер снимет и сам)
  for (const [k, by] of Object.entries(S.locks || {})) if (by === S.uid && z !== k) setLock(k, false);
  applyLocks();
  if (S.office && S.office !== r && S.office.setZone) S.office.setZone('');
  sendPos();
  // вышел из комнаты, где писал, — запись останавливается; экран комнаты смотрим только внутри
  if (S.myRec && S.myRec.room !== z) { stopRec(); toast('Вы вышли из комнаты — запись остановлена и сохранена.'); }
  if (S.myFace) S.myFace.room = BSH ? BSH.roomOfZone(z) : null;
  if (S.myFace && S.myFace.big && z !== 'hall') setBigFace(false, true); // ушёл из зала — видео над головой убираем
  if (BSH && BSH.roomOfZone(z) && S.room === S.office) maybeRoomHelp(z);
  if (BSH) { syncShows(); paintRec(); }
}
const zoneTag = () => `${netLevel(S.level)}:${S.zone || 'lobby'}`.slice(0, 24);
function sendPos() {
  room.api && room.api.send({ t: 'pos', x: S.pos.x, z: S.pos.z, r: S.rot, m: S.sitting ? 'sit' : 'walk', l: netLevel(S.level), g: zoneTag() });
}

// ---------- коллеги ----------
function membersSorted() {
  const b = S.board || {};
  const users = b.users || {};
  const ids = Array.from(new Set([b.owner, ...(b.members || [])].filter(Boolean)));
  const key = (id) => String((users[id] || {}).sort || (users[id] || {}).name || '');
  return ids.sort((a, c) => (a === b.owner ? -1 : c === b.owner ? 1 : key(a).localeCompare(key(c), 'ru')));
}

// Силуэт коллеги в другой зоне: капсула и голова, общий материал, без теней и анимации
const GHOST = { mat: null, body: null, head: null };
function ghostOf(p, on, at) {
  if (!on) { if (p.ghost) p.ghost.visible = false; return; }
  if (!p.ghost) {
    if (!GHOST.mat) {
      GHOST.mat = new THREE.MeshBasicMaterial({ color: 0x93c5fd, transparent: true, opacity: 0.35, depthWrite: false });
      GHOST.body = new THREE.CapsuleGeometry(0.24, 0.7, 4, 10);
      GHOST.head = new THREE.SphereGeometry(0.22, 12, 10);
    }
    const gr = new THREE.Group();
    const b = new THREE.Mesh(GHOST.body, GHOST.mat); b.position.y = 0.6;
    const h = new THREE.Mesh(GHOST.head, GHOST.mat); h.position.y = 1.3;
    gr.add(b, h); gr.renderOrder = 3;
    scene.add(gr); p.ghost = gr;
  }
  p.ghost.position.set(at.x, at.y, at.z);
  p.ghost.visible = true;
}

function personFor(uid, name) {
  let p = S.people.get(uid);
  if (!p) {
    p = { uid, name, status: 'away', prev: null, mesh: makePerson(uid, name), live: false, target: null, pres: {}, space: '', card: '', walk: null, seatAt: null };
    p.mesh.visible = false;
    scene.add(p.mesh);
    S.people.set(uid, p);
  }
  if (name && name !== p.name) { p.name = name; setPersonName(p.mesh, name); }
  return p;
}

function statusOf(p, now) {
  const r = Office.personStatus({ live: p.live, presence: p.pres, now });
  p.space = r.space || '';
  p.card = r.card || '';
  return r.st;
}
const STATUS_TEXT = { city: 'Сейчас в офисе', lk: 'В личном кабинете, ждёт у ресепшена', desk: 'В работе', away: 'Не в работе' };
const STATUS_DOT = { city: '#3b82f6', lk: '#8b5cf6', desk: '#22c55e', away: '#a1a1aa' };
function tabName(id) { const t = S.tabs.find((x) => x.id === id); return t ? t.name : 'Главная'; }
// Статусы (status.js): свой статус человека и авто («На созвоне», «Отошёл»)
const BS = window.BlockoStatus || null;
// Рабочий день и отчёты (workday.js). В демо кнопки дня нет.
const WD = window.BlockoWorkday || null;
if (DEMO || !WD) { const dayBtn = document.getElementById('cityDayBtn'); if (dayBtn) dayBtn.classList.add('hidden'); }
// кнопка «Мой статус» в шапке: свой статус видно тут, а не над своей головой
if (DEMO || GUEST || !BS) { const sb = document.getElementById('cityStatusBtn'); if (sb) sb.classList.add('hidden'); }
function autoOf(p, now) {
  if (!BS || p.status === 'away' || p.status === 'lk') return null;
  const a = BS.autoOf(p.pres, now);
  // кто сейчас ходит по офису, тот не «отошёл»
  return p.status === 'city' && a !== 'call' ? null : a;
}
function badgeOf(p, now) {
  if (!BS) return { text: '', dnd: false };
  const st = BS.get(p.uid);
  return { text: BS.badge(st, autoOf(p, now), now), dnd: BS.isDnd(st, now) };
}
function dotOf(p, now) {
  const b = badgeOf(p, now);
  if (b.dnd) return '#ef4444';
  if (b.text && p.status !== 'away') return '#f59e0b';
  return STATUS_DOT[p.status] || STATUS_DOT.away;
}
function statusLine(p) {
  const now = Date.now();
  const st = BS ? BS.view(BS.get(p.uid), now) : null;
  const mine = st ? [st.emoji, st.text, BS.untilText(st.until, now)].filter(Boolean).join(' ') : '';
  const auto = autoOf(p, now);
  let base = STATUS_TEXT[p.status] || '';
  if (p.status === 'desk') base = `В работе: вкладка «${tabName(p.space)}»${p.card ? `, ${p.card}` : ''}`;
  if (auto === 'call') base = `На созвоне · ${base}`;
  else if (auto === 'away') base = 'Отошёл от компьютера';
  return mine ? `${mine} · ${base}` : base;
}
function hashCode(str) { let h = 0; for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }

/** Чей кабинет: руководитель — в кабинете 0, дальше редакторы, потом зрители; кабинетов столько, сколько мест */
function updateCabins() {
  const r = S.office, b = S.board || {};
  S.cabOf = r ? Office.assignCabins({ members: membersSorted(), users: b.users || {}, owner: b.owner, seats: r.desks.length }) : new Map();
  S.cabUid = [];
  for (const [uid, i] of S.cabOf) S.cabUid[i] = uid;
  applyLooks();
}
/** Мой кабинет: номер или −1 (мест не хватило — работаю за свободным столом) */
const myCab = () => (S.cabOf && S.cabOf.has(S.uid) ? S.cabOf.get(S.uid) : -1);
/** Кто за каким столом: у каждого, кто в работе, свой стол в своём кабинете; без кабинета — в кресла чилл-зоны */
function updateSeating() {
  S.seating = new Map();
  const r = S.office;
  if (!r) return;
  updateCabins();
  const uids = [...S.people.values()].filter((p) => p.status === 'desk' || (p.walk && p.walk.kind === 'arrive')).map((p) => p.uid);
  S.extra = new Map();
  for (const uid of uids) {
    const i = S.cabOf.has(uid) ? S.cabOf.get(uid) : -1;
    if (i >= 0 && !(S.myDesk && S.myDesk.desk.i === i)) S.seating.set(uid, i); else S.extra.set(uid, S.extra.size);
  }
  paintPlates();
}
// ---------- вещи на стене своего кабинета: те же данные, что в окнах верхней панели ----------
const CabK = window.BlockoCabinet || null;
let wallKey = '';
/** Свой кабинет: доска «Мои задачи» из шторки, листочки из «Заметок», часы из учёта рабочего дня */
function paintWall() {
  const r = S.office;
  if (!r || !r.setMine || !CabK) return;
  const i = myCab();
  r.setMine(i);
  if (i < 0) return;
  if (drawers && !S.notesAsked) {
    S.notesAsked = true;
    drawers.notes().then((n) => { S.notes = n; paintWall(); }).catch(() => { S.notesAsked = false; });
  }
  const now = Date.now();
  const tasks = CabK.tasksFace(drawers ? drawers.myTasks() : []);
  const stickers = CabK.stickersOf(S.notes || '');
  const clock = CabK.clockFace(now, WD && !DEMO && WD.clock ? WD.clock(S.boardId, now) : null);
  const key = JSON.stringify([i, tasks, stickers, clock]);
  if (key === wallKey) return;
  wallKey = key;
  r.drawMine({ tasks, stickers, clock });
}
/** Нажали на вещь на стене: открыть то же окно, что в верхней панели */
function wallTap(h) {
  if (!h) return;
  if (h.kind === 'calendar') { if (drawers) drawers.openWin('calendar'); return; }
  if (h.kind === 'slides') { slideTap(h.which, h.uv); return; }
  if (h.kind === 'slideNav') { stepSlide(h.which, h.dir); return; }
  if (h.kind === 'roomPanel') { openRoomPanel(h.room); return; }
  if (h.kind === 'book') { openBook(); return; }
  if (h.kind === 'show') { openShowWin(h.room); return; }
  if (h.kind === 'logo') { if (canSetPlasma()) openLogoSetup(); else toast(`Логотип проекта «${BW() ? BW().logoFace(S.board).name : officeName()}».`); return; }
  if (h.cab !== myCab()) {
    toast(h.kind === 'picture' ? 'Эту картину выбрал хозяин кабинета.' : h.kind === 'worldclock' ? 'Эти часы настроил хозяин кабинета. Свои часы с городами можно выбрать в «Обустроить кабинет».' : 'Это кабинет коллеги. В вашем кабинете на стене ваши задачи, заметки и рабочий день.');
    return;
  }
  if (h.kind === 'stickers') { if (drawers) drawers.openWin('notes'); }
  else if (h.kind === 'tasks') { if (drawers && !drawers.state().open.includes('mine')) drawers.toggleList('mine'); }
  else if (h.kind === 'clock') { if (WD && !DEMO) WD.openDay(S.boardId); else toast('Учёт рабочего дня ведётся, когда вы вошли в аккаунт.'); }
  else if (h.kind === 'picture') openCabinetSetup();
  else if (h.kind === 'worldclock') { openCabinetSetup(); const el = $('cabClocks'); if (el && el.scrollIntoView) el.scrollIntoView({ block: 'center' }); }
}
const chairRay = new THREE.Raycaster();
{
  const ray = chairRay;
  const v2 = new THREE.Vector2();
  let down = null;
  canvas.addEventListener('pointerdown', (e) => { down = { x: e.clientX, y: e.clientY, t: performance.now() }; });
  canvas.addEventListener('pointerup', (e) => {
    const d = down;
    down = null;
    if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > 8 || performance.now() - d.t > 500) return;
    const r = S.room;
    if (S.atPc) return;
    const rect = canvas.getBoundingClientRect();
    v2.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
    ray.setFromCamera(v2, camera);
    // новогодний двор: нажали на подарок рядом — окно с поздравлением и рулеткой (newyear-gift.js)
    const gifts = (world.newYear && world.newYear.giftHits ? world.newYear.giftHits() : []).concat(r && r === S.office && r.newYearGifts ? r.newYearGifts() : []);
    if (gifts.length && window.BlockoNewYearGift) {
      const gh = ray.intersectObjects(gifts, false)[0];
      if (gh && Math.hypot(gh.point.x - S.pos.x, gh.point.z - S.pos.z) < 9) { openNewYearGift(); return; }
    }
    if (!r || !r.wallHits) return;
    const shown = (o) => { for (; o; o = o.parent) if (!o.visible) return false; return true; }; // спрятанное зонами не нажимается
    const hit = ray.intersectObjects(r.wallHits, false).find((h) => shown(h.object));
    // только то, к чему герой подошёл: через весь этаж не нажимается
    // плазму видно с дивана через весь кабинет — её можно нажать издалека
    if (hit && Math.hypot(hit.point.x - S.pos.x, hit.point.z - S.pos.z) < (/^(slides|slideNav|relax|show)$/.test(hit.object.userData.hit.kind) ? 16 : 6)) { wallTap({ ...hit.object.userData.hit, uv: hit.uv }); return; }
    // нажали на компьютер у стола рядом — садимся за него, если можно (как кнопка «Сесть за компьютер»)
    const desks = (r.desks || []).filter((d) => d.group && Math.hypot(d.x - S.pos.x, d.z - S.pos.z) < 4.5);
    const dh = desks.length ? ray.intersectObjects(desks.map((d) => d.group), true).find((h) => shown(h.object)) : null;
    if (!dh) { tapChair(r); return; }
    const dk = desks.find((x) => { for (let o = dh.object; o; o = o.parent) if (o === x.group) return true; return false; });
    const pa = dk ? placeActions('seat', { desk: dk }) : null;
    const sit = pa && pa.acts.find((a) => a.label === 'Сесть за компьютер');
    if (sit && !sit.disabled) sit.onClick();
    else if (pa && pa.note) toast(pa.note);
  });
}

/** Новогодний подарок: в демо и у гостя — рулетка понарошку; шапка Деда Мороза сразу появится в редакторе внешности */
function openNewYearGift() {
  const NY = window.BlockoNewYearGift;
  if (!NY) return;
  NY.open({ demo: DEMO, onPrize: (id) => { if (id === 'santa') S.giftSanta = true; } });
}
// свой приз сезона: шапка Деда Мороза видна в «Внешности героя» только получившим
if (!DEMO && window.BlockoNewYearGift) setTimeout(() => { window.BlockoNewYearGift.mine().then((id) => { if (id === 'santa') S.giftSanta = true; }).catch(() => {}); }, 4000);

/** Нажали на кресло или диван рядом (не игровой пуф): садимся, как кнопкой «Сесть» */
function tapChair(r) {
  if (!r || r !== S.office || S.sitting || !r.chairs) return;
  const pl = new THREE.Plane(new THREE.Vector3(0, 1, 0), -(r.y + 0.45));
  const pt = new THREE.Vector3();
  if (!chairRay.ray.intersectPlane(pl, pt)) return;
  let best = null, bd = 0.75;
  for (const c of r.chairs) {
    if (c.game != null || Math.hypot(c.x - S.pos.x, c.z - S.pos.z) > 8) continue;
    const dd = Math.hypot(c.x - pt.x, c.z - pt.z);
    if (dd < bd && r.zoneOf(c.x, c.z) === S.zone) { bd = dd; best = c; }
  }
  if (!best) return;
  if (best.zone === 'cabinet' && !best.guest && (best.cab || 0) !== myCab()) { toast('Это кабинет руководителя проекта, сесть здесь может только он.'); return; }
  sitChair(best);
}
/** Таблички на дверях: имя хозяина и лампочка статуса */
function paintPlates() {
  const r = S.office, b = S.board || {};
  if (!r || !r.drawPlate) return;
  const now = Date.now();
  r.desks.forEach((d) => {
    const uid = S.cabUid[d.i];
    if (!uid) { r.drawPlate(d.i, '', 'away'); return; }
    const u = (b.users || {})[uid] || {};
    const name = uid === S.uid ? (u.name || S.name || 'Вы') : (u.name || 'Участник');
    r.drawPlate(d.i, name, plateState(uid, now), uid === S.uid && !GUEST);
  });
}
function plateState(uid, now) {
  if (uid === S.uid) {
    const st = BS ? BS.mine() : null;
    if (st && BS.isDnd(st, now)) return 'dnd';
    return st ? 'busy' : 'free';
  }
  const p = S.people.get(uid);
  if (!p || p.status === 'away' || p.status === 'lk') return 'away';
  const b = badgeOf(p, now);
  return b.dnd ? 'dnd' : (b.text ? 'busy' : 'free');
}
/** Дверь кабинета закрыта для гостя, если хозяин просил не беспокоить */
function doorLocked(i, uid, at) {
  // кабинет директора закрыт изнутри: войти нельзя никому, кроме закрывшего; изнутри выйти можно всегда
  const lockBy = i === 0 && S.locks ? S.locks.c0 : '';
  if (lockBy && lockBy !== uid && !(at && S.office && S.office.inBoss && S.office.inBoss(at.x, at.z))) return true;
  const owner = S.cabUid && S.cabUid[i];
  if (!owner || owner === uid) return false;
  const now = Date.now();
  // хозяин сказал «Войдите»: у гостя и у хозяина дверь открыта 2 минуты
  if (owner === S.uid ? (S.letGuests[uid] || 0) > now : uid === S.uid && (S.letIn[owner] || 0) > now) return false;
  return plateState(owner, now) === 'dnd' || ownerInside(owner, i);
}
/** Хозяин у себя в кабинете: тогда дверь закрыта и в неё стучат */
function ownerInside(owner, i) {
  if (owner === S.uid) return S.zone === `c${i}`;
  const p = S.people.get(owner);
  if (!p || !p.live) return false;
  const g = p.target && typeof p.target.g === 'string' ? p.target.g.split(':')[1] : '';
  if (g) return g === `c${i}`;
  return !!(S.office && S.office.zoneOf && S.office.zoneOf(p.mesh.position.x, p.mesh.position.z) === `c${i}`);
}
/** Владелец проекта: ему стол и кабинет руководителя (в демо это вы) */
const isBoss = () => !!(S.board && S.uid && S.board.owner === S.uid);

/** Над монитором коллеги — задача, которую он открыл (если он не скрыл это) */
function setDeskTag(d, text) {
  if (d.tagText === text) return;
  if (d.tag) { scene.remove(d.tag); d.tag.material.map.dispose(); d.tag = null; }
  d.tagText = text;
  if (!text) return;
  d.tag = labelSprite(text.length > 38 ? `${text.slice(0, 37)}…` : text, { size: 36, scale: 0.28, color: '#1e3a8a', bg: 'rgba(239,246,255,0.95)' });
  // сразу над монитором: читается как подпись экрана и не налезает на имя сидящего
  d.tag.position.set(d.mon ? d.mon.x : d.x, d.y + 1.78, d.mon ? d.mon.z : d.z - 0.3);
  scene.add(d.tag);
}

/** Где сидит человек за столом: стул чуть ближе к столу, чем точка, куда к нему подходят */
const sitSpot = (d) => (d.sit ? { x: d.sit.x, z: d.sit.z } : { x: d.x, z: d.z + 0.9 });
/** Кому не хватило стола: садится в чилл-зоне, на диван или в кресло; мест нет — стоит у кухни */
function restSpot(r, uid) {
  const list = r.chairs.filter((c) => c.zone === 'chill');
  const k = S.extra && S.extra.has(uid) ? S.extra.get(uid) : hashCode(uid);
  if (list.length && k < list.length) { const c = list[k]; return { x: c.x, z: c.z, rot: c.rot, rest: true }; }
  return { x: r.x + r.W / 2 - 3 - (hashCode(uid) % 5) * 1.2, z: r.z + r.D / 2 - 3, rot: Math.PI };
}

/** Место коллеги в офисе: стул его стола или место в чилл-зоне */
function spotOf(p) {
  const r = S.office;
  const i = S.seating.has(p.uid) ? S.seating.get(p.uid) : -1;
  const d = i >= 0 ? r.desks[i] : null;
  return d ? { ...sitSpot(d), desk: d } : { ...restSpot(r, p.uid), desk: null };
}

/** Путь коллеги: вход → ресепшен → лифт → офис → стол (уход — обратно) */
function startWalk(p, kind) {
  const r = S.office;
  if (!r) return;
  if (kind === 'arrive') updateSeating();
  const seat = kind === 'arrive' ? spotOf(p) : (p.seatAt || spotOf(p));
  const pts = Office.commutePath({
    // в обход стойки ресепшена и растений: по оси лобби
    door: tower.door, front: { x: tower.x, z: tower.reception.z }, reception: tower.reception,
    hall: [{ x: tower.x, z: tower.reception.z }, { x: tower.x, z: tower.elevator.z }],
    lobbyLift: tower.elevator, officeLift: r.elevator, aisleX: r.aisleX, seat, level: r.level,
    // к своему столу — через дверь своего кабинета
    route: seat.desk && r.cabinRoute ? r.cabinRoute(seat.desk.i) : null,
  }, kind);
  p.walk = { kind, pts, len: Office.pathLength(pts), at: 0 };
}

/** Плавный поворот фигуры к углу a */
function turnTo(mesh, a, dt) {
  const d = Math.atan2(Math.sin(a - mesh.rotation.y), Math.cos(a - mesh.rotation.y));
  mesh.rotation.y += Math.abs(d) > 2.5 && dt === 0 ? d : d * Math.min(1, dt * 9);
}

function updatePeople(dt, now) {
  const t = now / 1000;
  const r = S.office;
  const desks = r ? r.desks : [];
  for (const d of desks) { d.busy = false; d.who = ''; }
  let lkN = 0;
  for (const p of S.people.values()) {
    const st = statusOf(p, now);
    // приход и уход — только когда статус поменялся после первого чтения присутствия
    if (S.presLoaded) {
      const kind = Office.commuteOf(p.prev, st);
      if (kind && r) startWalk(p, kind);
      p.prev = st;
    }
    p.status = st;
    if (now - (p.badgeAt || 0) > 1000) {
      p.badgeAt = now;
      const b = st === 'away' ? { text: '', dnd: false } : badgeOf(p, now);
      setPersonBadge(p.mesh, b.text ? b.text.replace(/^(\S+ )?(.+)$/u, (x, e, t) => (e || '') + tr(t)) : '', b.dnd);
    }
    let vis = false;
    let state = 'idle';
    const m = p.mesh.position;
    if (p.walk) {
      p.walk.at += dt * PEOPLE_SPEED;
      const at = Office.pathAt(p.walk.pts, p.walk.at);
      m.set(at.x, floorAt(at.l), at.z);
      turnTo(p.mesh, at.ang, dt);
      vis = !at.lift && at.l === S.level;
      state = 'walk'; p.speed = PEOPLE_SPEED;
      if (at.done) { if (p.walk.kind === 'leave') p.seatAt = null; p.walk = null; }
    } else if (st === 'city' && p.target) {
      const k = Math.min(1, dt * 8);
      const dx = p.target.x - m.x, dz = p.target.z - m.z;
      const l = localLevel(p.target.l);
      if (Math.hypot(dx, dz) > 20 || (p.lv || 0) !== l) { m.x = p.target.x; m.z = p.target.z; } // лифт: сразу на этаж
      else { if (Math.hypot(dx, dz) > 0.05) state = 'walk'; m.x += dx * k; m.z += dz * k; p.speed = dt > 0 ? Math.hypot(dx * k, dz * k) / dt : 0; }
      if (p.target.m === 'sit' && state !== 'walk') state = 'rest';
      p.lv = l;
      m.y = floorAt(l);
      turnTo(p.mesh, p.target.r || 0, dt);
      vis = l === S.level;
    } else if (st === 'lk') {
      // В личном кабинете — ждёт в лобби, у диванов напротив ресепшена (не загораживая стойку)
      const a = lkN++;
      m.set(tower.x - 11 + (a % 6) * 1.6, 0, tower.z + 8 + Math.floor(a / 6) * 1.5);
      p.mesh.rotation.y = Math.PI / 2;
      vis = S.level === 0;
    } else if (st === 'desk' && r) {
      const sp = spotOf(p);
      p.seatAt = { x: sp.x, z: sp.z };
      m.set(sp.x, r.y, sp.z);
      p.mesh.rotation.y = sp.desk ? (sp.desk.face != null ? sp.desk.face : Math.PI) : (sp.rot || 0);
      if (sp.desk) { sp.desk.busy = true; sp.desk.who = p.card; state = 'sit'; } else if (sp.rest) state = 'rest';
      vis = S.level === r.level;
    }
    // в другой зоне коллега виден лёгким силуэтом: понятно, что там кто-то есть
    let ghost = false;
    if (vis && r && S.room === r && S.zone && r.zoneOf(m.x, m.z) !== S.zone) { vis = false; ghost = !tintHides(r.zoneOf(m.x, m.z)); }
    p.mesh.visible = vis;
    ghostOf(p, ghost, m);
    if (vis) animatePerson(p.mesh, t, state, { speed: p.speed });
  }
  const mine = S.myDesk && S.myDesk.desk;
  if (mine && S.atPc) mine.busy = true;
  for (const d of desks) {
    // свободный компьютер — заставка Blocko, занятый — доска на экране
    // свой стол во время подлёта и за компьютером — заставка: поверх неё уже открывается настоящий экран
    const tex = d === mine && (S.atPc || pcFly.w > 0) ? SCREEN.saver : d.busy ? SCREEN.work : SCREEN.saver;
    if (d.screen.map !== tex) { d.screen.map = tex; d.screen.emissiveMap = tex; d.screen.needsUpdate = true; }
    d.screen.emissiveIntensity = d.busy ? 0.85 : 0.6;
    // ярлык задачи над монитором — только когда вы в офисе
    setDeskTag(d, d.busy && d !== mine && S.room ? d.who : '');
  }
}

async function pollPresence() {
  if (DEMO || !S.boardId || document.hidden) return;
  const boardId = S.boardId;
  try {
    const snap = await db.collection('boards').doc(boardId).collection('presence').get();
    if (boardId !== S.boardId) return;
    snap.forEach((doc) => {
      const p = S.people.get(doc.id);
      if (p) p.pres = doc.data() || {};
    });
  } catch (e) { /* нет доступа — покажем без статусов */ }
  S.presLoaded = true;
  if (drawers) drawers.refresh('people');
}

// ---------- свет в офисе: личная настройка, у каждого своя ----------
const LIGHT_KEY = 'blocko_city_light';
S.light = (() => { try { const v = JSON.parse(localStorage.getItem(LIGHT_KEY) || 'null'); if (v && typeof v.level === 'number') return { on: v.on !== false, level: Math.max(0, Math.min(1, v.level)) }; } catch (e) { /* по умолчанию */ } return { on: true, level: 0.7 }; })();
/** Множитель света в здании: 0.7 — обычный, 1 — ярко, выключено — тускло, только свет из окон */
function lightK() { return S.light.on ? 0.4 + S.light.level * 0.86 : 0.14; }
function setLight(v) {
  S.light = { on: v.on !== false, level: Math.max(0, Math.min(1, v.level)) };
  try { localStorage.setItem(LIGHT_KEY, JSON.stringify(S.light)); } catch (e) { /* ок */ }
  updateSky(Date.now());
}

// ---------- день и ночь ----------
/** Лампы внутри включаются в сумерках; в здании их свет ярче, чем на улице */
function updateRoomLight(dt) {
  const night = Math.max(0, Math.min(1, ((S.night || 0) - 0.35) / 0.4));
  const inside = indoors(), k = inside ? lightK() : 1;
  const want = inside ? (S.light.on ? night * 1.15 * k + Math.max(0, k - 1) * 0.8 : 0) : night * 0.15;
  roomLight.intensity += (want - roomLight.intensity) * Math.min(1, dt * 3);
}

function updateSky(now) {
  const d = new Date(now);
  const h = EVENING_PREVIEW ? 20 : d.getHours() + d.getMinutes() / 60;
  const day = Math.max(0, Math.min(1, (Math.sin(((h - 6) / 24) * Math.PI * 2) + 0.25) * 1.4));
  const sky = new THREE.Color(0x0f172a).lerp(new THREE.Color(0xdbeafe), day);
  scene.background = sky;
  scene.fog.color.copy(sky);
  skyUni.bottom.value.copy(sky);
  skyUni.top.value.copy(new THREE.Color(0x0b1120).lerp(new THREE.Color(0x60a5fa), day));
  const k = indoors() ? lightK() : 1; // свет выключен — в офисе тускло, остаётся свет из окон
  scene.environmentIntensity = (0.12 + day * 0.33) * k;
  sun.intensity = (0.25 + day * 1.4) * (0.5 + 0.5 * Math.min(1, k));
  hemi.intensity = (0.3 + day * 0.5) * k;
  // окна и лампы зажигаются постепенно, в сумерках
  const glow = Math.max(0, Math.min(1, (0.45 - day) / 0.2)) * 0.85;
  for (const w of world.windows) w.material.emissiveIntensity = glow;
  S.night = 1 - day;
  // солнце: утром с востока, вечером с запада; низкое — тёплое, ночью — холодная луна
  const az = ((h - 12) / 12) * Math.PI * 0.85;
  const lift = 0.35 + day * 0.65;
  const lx = Math.sin(az) * 60, lz = 30 + Math.cos(az) * 20, ly = 30 + lift * 60;
  sun.color.set(day < 0.15 ? 0xbfd3ff : 0xfff3df).lerp(new THREE.Color(0xffb070), day < 0.15 ? 0 : Math.max(0, 0.6 - day) * 1.2);
  const p = S.me ? S.me.position : { x: 0, z: 0 };
  // точка солнца шагает по сетке, чтобы тени не дрожали
  const step = (SHADOW_SPAN * 2) / sun.shadow.mapSize.x * 4;
  const sx = Math.round(p.x / step) * step, sz = Math.round(p.z / step) * step;
  sun.position.set(sx + lx, ly, sz + lz);
  sun.target.position.set(sx, 0, sz);
}

// ---------- места и действия ----------
const PLACE_ICON = { reception: 'concierge-bell', seat: 'monitor', lift: 'arrow-up-down', person: 'message-circle', door: 'door-closed', meet: 'video', screen: 'presentation', directory: 'list', chair: 'armchair', team: 'users', plasma: 'tv', show: 'presentation', book: 'book-open', panel: 'sliders-horizontal' };

/** Что рядом с героем: ближайшее из мест и коллег (у каждого места свой радиус) */
function nearPlace() {
  const p = S.pos;
  let best = null, bestK = 1;
  // то, к чему герой повёрнут, важнее того, что просто рядом; люди уступают месту (ресепшену, лифту, столу)
  const fx = Math.sin(S.rot), fz = Math.cos(S.rot);
  const offer = (cand, pt, radius) => {
    const dx = pt.x - p.x, dz = pt.z - p.z, dist = Math.hypot(dx, dz);
    let k = dist / radius;
    if (k >= 1) return;
    if (dist > 0.4) k *= (dx * fx + dz * fz) / dist > 0.3 ? 0.85 : 1.15;
    if (cand.type === 'person') k *= 1.2;
    if (k < bestK) { bestK = k; best = cand; }
  };
  const gy = S.me ? S.me.position.y : 0;
  for (const q of S.people.values()) {
    if (!q.mesh.visible || Math.abs(q.mesh.position.y - gy) > 1) continue;
    offer({ type: 'person', uid: q.uid, key: q.uid }, q.mesh.position, 1.8);
  }
  if (S.room) {
    const r = S.room;
    offer({ type: 'lift', key: 'office' }, r.elevator, 3);
    offer({ type: 'screen', key: `s${S.screenTab}` }, r.screenSpot, 3.2);
    for (const d of r.desks) offer({ type: 'seat', desk: d, key: `${d.i}:${d.busy}:${S.sitting && S.sitting.desk === d ? 1 : 0}` }, d.seat, 1.9);
    // закрытая дверь чужого кабинета: постучать
    if (r === S.office && r.doorSpots) for (const ds of r.doorSpots) if (doorLocked(ds.i, S.uid)) offer({ type: 'door', cab: ds.i, key: `d${ds.i}` }, ds, 2.1);
    offer({ type: 'team', key: 't' }, r.teamSpot, 3);
    if (r === S.office && r.plasmaSpot && S.zone === 'c0') offer({ type: 'plasma', key: 'pl' }, r.plasmaSpot, 2.4);
    // книга на столике у дивана: открыть свою ссылку
    if (r === S.office && S.zone === 'c0' && r.plan && r.plan.bossRoom && r.plan.bossRoom.sideTable) {
      const st = r.plan.bossRoom.sideTable;
      offer({ type: 'book', key: `bk${BW() ? BW().bookLink(S.board).url : ''}` }, { x: r.x + st.x, z: r.z + st.z }, 1.5);
    }
    // пульт у двери директора: стёкла и замок
    if (r === S.office && r.panelSpots && S.zone === 'c0') for (const ps of r.panelSpots) if (ps.room === 'c0') offer({ type: 'panel', room: 'c0', key: `pn${panelKey('c0')}` }, ps, 1.7);
    if (r === S.office && r.relaxSpot && r.chillAt && r.chillAt(S.pos.x, S.pos.z) > 0) offer({ type: 'relax', key: `rx${S.chillMine}${chillShared()}` }, r.relaxSpot, 3.2);
    // идёт или скоро созвон: у переговорной (или зала) — «Присоединиться»
    if (r === S.office && !S.sitting) {
      const jm = joinableMeet();
      if (jm) { const rc = r.plan[jm.room === 'hall' ? 'hall' : 'meeting']; if (rc) offer({ type: 'meet', id: jm.id, key: `m${jm.id}` }, { x: r.x + (rc.x1 + rc.x2) / 2, z: r.z + (rc.z1 + rc.z2) / 2 }, Math.max(4, (rc.x2 - rc.x1) / 2 + 1.5)); }
    }
    // переговорная и зал: показ на экране комнаты и запись — с любого места в комнате
    const shr = r === S.office && BSH ? BSH.roomOfZone(S.zone) : null;
    // В комнате одно меню: стул рядом — кнопка «Сесть» в нём же, а не отдельное меню поверх
    if (shr) {
      let chair = null, cd = 1.3;
      if (!S.sitting) for (const c of r.chairs) { const d = Math.hypot(c.x - p.x, c.z - p.z); if (d < cd && r.zoneOf(c.x, c.z) === shr) { cd = d; chair = c; } }
      return { type: 'show', room: shr, chair, key: `sh${shr}${chair ? chair.i : ''}${shr === 'hall' && onStage() ? 'S' : ''}${showKey()}${panelKey(shr)}` };
    }
    // кресла и диваны: подсказка — только когда герой подошёл вплотную и ещё не сидит
    if (!S.sitting) for (const c of r.chairs) offer({ type: 'chair', chair: c, key: c.game != null ? `c${c.i}:${S.gamesVer || 0}` : `c${c.i}` }, c, 1.1);
  } else {
    offer({ type: 'lift', key: 'lobby' }, tower.elevator, 3);
    offer({ type: 'reception', key: 'r' }, tower.reception, 4.5);
    offer({ type: 'directory', key: 'd' }, tower.directory, 2.6);
  }
  return best;
}

function act(label, onClick, { main = false, disabled = false } = {}) {
  return { label, onClick, main, disabled };
}

const officeName = () => (S.office ? S.office.name : 'Офис');
const floorName = () => (S.office ? Office.floorLabel(S.office.idx) : 'Этаж 2');
const boardTitle = (b) => Office.officeOf(b.data).name;
const floorIdxOf = (id) => Math.max(0, S.boards.findIndex((b) => b.id === id));

/** Поехать на этаж проекта: свой — просто подняться, другой — переключиться на проект и подняться */
function rideTo(id) {
  closeSheet();
  if (id === S.boardId) { goOffice(); return; }
  const b = S.boards.find((x) => x.id === id);
  if (!b) return;
  enterBoard(b.id, b.data, { up: true });
}

/** Табло этажей крупно: строка — этаж проекта, нажатие — поездка на лифте */
function openFloors() {
  const rows = S.boards.slice(0, Office.MAX_TOWER).map((b, i) => {
    const cur = b.id === S.boardId;
    const here = cur && S.room;
    return `<button type="button" data-floor="${esc(b.id)}" class="w-full flex items-center gap-3 rounded-xl px-3 h-12 text-left ${cur ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700'}">
      <span class="w-9 shrink-0 font-bold tabular-nums">${i + 2}</span><span class="flex-1 truncate font-semibold">${esc(boardTitle(b))}</span>${cur ? `<span class="text-xs opacity-80">${here ? 'вы здесь' : 'ваш проект сейчас'}</span>` : ''}</button>`;
  }).join('');
  openSheet('Этажи', `<div class="grid gap-2">
    <button type="button" data-floor="" class="w-full flex items-center gap-3 rounded-xl px-3 h-12 text-left bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700"><span class="w-9 shrink-0 font-bold">1</span><span class="flex-1 font-semibold">Лобби и ресепшен</span>${S.room ? '' : '<span class="text-xs opacity-70">вы здесь</span>'}</button>
    ${rows}</div>
    <p class="mt-3 text-xs text-gray-500">Каждый ваш проект — свой этаж. Коллеги встречают вас на этаже проекта, где вы работаете вместе.</p>`);
  for (const el of $('citySheetBody').querySelectorAll('[data-floor]')) {
    el.addEventListener('click', () => { const id = el.dataset.floor; if (id) rideTo(id); else { closeSheet(); if (S.room) goLobby(); } });
  }
}
const workingCount = () => [...S.people.values()].filter((p) => p.status === 'desk').length;

function placeActions(type, near = {}) {
  const acts = [];
  let name = '', note = '';
  switch (type) {
    case 'reception': {
      name = 'Ресепшен';
      const n = workingCount();
      note = `Офис «${officeName()}»: ${floorName().toLowerCase()}, мест: ${S.seats}.` + (n ? ` Сейчас в работе: ${n}.` : ' Пока никого нет в работе.') + ' Лифт в левом дальнем углу лобби.';
      // несколько проектов: сразу один список этажей, без первого проекта и «других этажей»
      acts.push(S.boards.length > 1 ? act('Выбрать этаж', openFloors, { main: true }) : act('Подняться в офис', goOffice, { main: true }));
      break;
    }
    case 'directory':
      name = 'Табло этажей';
      note = S.boards.length > 1 ? `Ваших проектов: ${S.boards.length}, у каждого свой этаж. Выберите строку, и лифт отвезёт.` : 'Ваш проект — на втором этаже. Новый проект в Blocko появится здесь отдельным этажом.';
      acts.push(act('Выбрать этаж', openFloors, { main: true }));
      break;
    case 'lift':
      name = 'Лифт';
      note = S.room ? `Вы в офисе «${officeName()}», ${floorName().toLowerCase()}. В списке все ваши проекты и лобби.` : 'В списке все ваши проекты, у каждого свой этаж.';
      acts.push(act('Выбрать этаж', openFloors, { main: true }));
      break;
    case 'screen': {
      const tab = S.tabs[S.screenTab];
      const sc = screenCfg();
      name = 'Большой экран';
      if (sc.mode === 'banner') note = 'На экране баннер команды.';
      else if (sc.mode === 'video') note = 'На экране видео: играет без звука по кругу, пока вы рядом.';
      else note = `Сейчас на экране вкладка «${tab ? tab.name : 'Главная'}», только просмотр. Нажмите на задачу на экране — откроется крупно.`;
      if (canSetScreen()) note += ` ${tr('Слайды переключаются стрелками внизу экрана.')}`;
      acts.push(act('Во весь экран', () => openFull('hall'), { main: true }));
      if (sc.mode === 'board') S.tabs.forEach((tb, i) => { if (i !== S.screenTab) acts.push(act(`Показать вкладку «${tb.name}»`, () => showTab(i))); });
      slideActs('hall', sc, acts);
      break;
    }
    case 'relax': {
      name = 'Экран чилл-зоны';
      const snd = chillVideoSound();
      note = snd ? (S.chillMine === 'video' ? 'Звук видео слышите только вы, у остальных музыка.' : 'Звук видео слышат все в чилл-зоне вместо музыки.')
        : chillShared() === 'all' ? 'Звук видео включён для всех, у вас он выключен.' : 'Видео без звука, играет музыка.';
      acts.push(act('Видео и звук', () => openRelaxSetup(), { main: true }));
      if (chillShared() === 'all') acts.push(act(S.chillMine === 'mute' ? 'Включить звук у себя' : 'Выключить звук у себя', () => setChillMine(S.chillMine === 'mute' ? '' : 'mute')));
      else acts.push(act(S.chillMine === 'video' ? 'Выключить звук у себя' : 'Звук только мне', () => setChillMine(S.chillMine === 'video' ? '' : 'video')));
      acts.push(act('Во весь экран', () => openFull('chill')));
      if (chillSlides().length > 1) acts.push(act(chillSlideNow().id === 'video' ? 'Смотреть партию' : 'Следующий слайд', () => stepSlide('chill', 1)));
      break;
    }
    case 'plasma': {
      const pc = plasmaCfg();
      name = 'Плазма';
      note = pc.mode === 'video' ? 'Видео без звука по кругу. Во весь экран — со звуком.' : pc.mode === 'banner' ? 'На плазме баннер.' : pc.mode === 'stats' ? 'На плазме показатели проекта.' : 'На плазме главная вкладка проекта. Нажмите на задачу — откроется крупно.';
      note += canSetPlasma() ? ` ${tr('Слайды переключаются стрелками внизу плазмы.')}` : ` ${tr('Слайды переключает руководитель.')}`;
      acts.push(act('Во весь экран', () => openFull('boss'), { main: true }));
      slideActs('boss', pc, acts);
      break;
    }
    case 'seat': {
      const d = near.desk;
      const owner = S.cabUid ? S.cabUid[d.i] : '';
      const mine = owner ? owner === S.uid : (S.myDesk && S.myDesk.desk === d);
      const ownerName = (owner && (((S.board && S.board.users) || {})[owner] || {}).name) || 'коллега';
      name = mine ? 'Мой кабинет' : d.boss ? 'Кабинет руководителя' : owner ? `Кабинет: ${ownerName}` : 'Свободный кабинет';
      if (owner && !mine) {
        note = d.boss
          ? 'Это кабинет руководителя проекта, за этим столом работает только он. Поговорить можно здесь или в переговорной.'
          : `Здесь работает ${ownerName}, за этим столом сидит только хозяин кабинета. ${myCab() >= 0 ? 'У вас свой кабинет: на двери ваше имя.' : 'Поговорить можно здесь или в переговорной.'}`;
        break;
      }
      if (!owner && myCab() >= 0) { note = 'Кабинет ждёт нового сотрудника. Ваш кабинет — с вашим именем на двери.'; break; }
      note = mine ? 'Ваш кабинет. На компьютере — настоящая доска проекта. Календарь, задачи, листочки и часы на стене открываются нажатием.' : 'Кабинет пока свободен: можно поработать здесь. На компьютере — настоящая доска проекта.';
      acts.push(act('Сесть за компьютер', () => sitAt(d), { main: true, disabled: d.busy && !mine }));
      // просто сесть в кресло за столом, без компьютера; сидя — встать
      if (S.sitting && S.sitting.desk === d) acts.push(act('Встать', standUp));
      else acts.push(act('Сесть', () => sitDesk(d), { disabled: d.busy && !mine }));
      if (mine && owner) acts.push(act('Обустроить кабинет', openCabinetSetup));
      if (owner && !mine && canAssign()) acts.push(act('Поставить задачу', () => openNewTask(owner)));
      // Стол руководителя: экран команды — кто в работе, над чем, отчёты за день (workday.js)
      if (d.boss && WD && !DEMO && S.board && S.board.owner === S.uid) acts.push(act('Экран команды', () => WD.openTeam(S.boardId, 'now')));
      break;
    }
    case 'chair': {
      const c = near.chair;
      if (c.game != null && games()) { gameActions(c, acts, (n, t) => { name = n; note = t; }); break; }
      name = ZONE_NAME[c.zone] || 'Кресло';
      if (c.zone === 'cabinet' && !c.guest && (c.cab || 0) !== myCab()) { note = 'Это кабинет руководителя проекта, сесть здесь может только он.'; break; }
      if (c.zone === 'cabinet' && c.guest) name = c.part === 'desk' ? 'Кресло для посетителя' : 'Диван для гостей';
      const taken = takenChairs();
      note = taken.has(c.i) ? 'Место занято. Сядете на ближайшее свободное рядом.' : 'Свободное место. Через кресла можно проходить, сесть — на любое.';
      acts.push(act('Сесть', () => sitChair(c), { main: true }));
      break;
    }
    case 'show': {
      showActions(acts, (n, t) => { name = n; note = t; }, near.chair);
      // переговорная и зал: стёкла и замок — с любого места в комнате
      if (near.room === 'meeting' || near.room === 'hall') {
        const lk = S.locks && S.locks[near.room];
        acts.push(act(lk ? (lk === S.uid ? 'Открыть дверь' : 'Дверь закрыта') : 'Закрыть дверь', () => toggleLock(near.room), { disabled: !!lk && lk !== S.uid }));
        acts.push(act('Стёкла', () => openRoomPanel(near.room)));
      }
      break;
    }
    case 'book': {
      const bk = BW() ? BW().bookLink(S.board) : { url: '' };
      name = bk.url ? (bk.title || 'Книга') : 'Книга';
      note = bk.url ? 'Нажмите на книгу или кнопку — откроется ваша ссылка.' : (canSetPlasma() ? 'Выберите, что будет открывать эта книга: сайт или веб-приложение.' : 'Руководитель ещё не выбрал, что открывает эта книга.');
      if (bk.url || canSetPlasma()) acts.push(act(bk.url ? 'Открыть' : 'Выбрать ссылку', openBook, { main: true }));
      break;
    }
    case 'panel': {
      const lk = S.locks && S.locks[near.room], lv = glassOf(near.room);
      name = 'Пульт у двери';
      // две фразы — каждая переводится отдельно
      const glassLine = lv > 0.01 ? tr('Стёкла затемнены на {0}%.').replace('{0}', String(Math.round(lv * 100))) : tr('Стёкла прозрачные.');
      const doorLine = lk ? (lk === S.uid ? tr('Дверь закрыта вами: снимется, когда выйдете.') : tr('Дверь закрыл(а) {0}.').replace('{0}', personName(lk))) : tr('Дверь открыта.');
      note = `${glassLine} ${doorLine}`;
      acts.push(act(lv > 0.01 ? 'Сделать прозрачными' : 'Затемнить стёкла', () => setGlassLevel(near.room, lv > 0.01 ? 0 : 0.85), { main: true }));
      acts.push(act(lk ? (lk === S.uid ? 'Открыть дверь' : 'Дверь закрыта') : 'Закрыть дверь', () => toggleLock(near.room), { disabled: !!lk && lk !== S.uid }));
      acts.push(act('Настроить', () => openRoomPanel(near.room)));
      break;
    }
    case 'team': {
      const n = S.office ? S.office.teamCount || 0 : 0;
      name = 'Стена команды';
      note = `Фото и имена всех, кто работает в проекте${n ? `, сейчас их ${n}` : ''}. Кто в сети — в шторке «Онлайн».`;
      if (drawers) acts.push(act('Кто в сети', () => { if (!drawers.state().open.includes('online')) drawers.toggleList('online'); }, { main: true }));
      break;
    }
    case 'meet': {
      const mt = S.meets.find((x) => x.id === near.id);
      if (!mt) break;
      const st = ML.nextStart(mt, Date.now());
      name = `Созвон «${mt.title}»`;
      note = Date.now() >= st ? 'Идёт сейчас. Садитесь — микрофон включится, вас услышат все в комнате.' : `Начнётся в ${hhmm(st)}. Можно сесть заранее.`;
      acts.push(act('Присоединиться', () => joinMeet(mt.id), { main: true }));
      break;
    }
    case 'door': {
      const owner = S.cabUid ? S.cabUid[near.cab] : '';
      const q = S.people.get(owner);
      const who = q ? q.name : 'Коллега';
      const dnd = plateState(owner, Date.now()) === 'dnd';
      name = `Кабинет: ${who}`;
      note = dnd ? `${who} просит не беспокоить. Лучше написать — ответит, когда освободится.` : `${who} у себя, дверь закрыта. Постучите — откроет или ответит «чуть позже».`;
      if (near.cab === 0 && S.locks && S.locks.c0 && S.locks.c0 !== S.uid) note = `${tr('Дверь закрыта изнутри.')} ${note}`;
      if (!dnd) acts.push(act('Постучать', () => knockTo(owner, 'knock'), { main: true }));
      acts.push(act('Написать', () => openMessage(owner), { main: dnd }));
      if (canAssign()) acts.push(act('Поставить задачу', () => openNewTask(owner)));
      break;
    }
    case 'person': {
      const q = S.people.get(near.uid);
      name = q ? q.name : 'Коллега';
      note = q ? statusLine(q) : '';
      acts.push(act('Написать', () => openMessage(near.uid), { main: true }));
      if (S.room) acts.push(act('Позвать в переговорную', () => knockTo(near.uid, 'meet')));
      if (S.room && myCab() >= 0) acts.push(act('Зайти ко мне', () => knockTo(near.uid, 'come')));
      if (canAssign()) acts.push(act('Поставить задачу', () => openNewTask(near.uid)));
      if (canCall()) acts.push(act('Позвонить', () => callPerson(near.uid)));
      if (S.room && !DEMO && games()) acts.push(act('Позвать играть', () => inviteToPlay(near.uid)));
      break;
    }
    default: break;
  }
  return { name, note, acts };
}

/** Esc у места: спрятать подсказку, ещё раз — вернуть. E у места выполняет главное действие и в спрятанном виде */
const placeId = (near) => (near ? `${near.type}|${near.key || ''}` : '');
function togglePlace() {
  const near = !$('cityPc').classList.contains('hidden') ? null : nearPlace();
  S.placeHidden = Office.toggleHidden(S.placeHidden || '', placeId(near));
  renderPlace(true);
}
function renderPlace(force) {
  const near = nearPlace();
  S.placeHidden = Office.keepHidden(S.placeHidden || '', placeId(near));
  const key = near ? `${near.type}|${near.key || ''}|${S.live}|${S.tabs.length}|${S.seats}|${workingCount()}|${S.placeHidden}` : '';
  if (!force && key === S.placeKey) return;
  S.placeKey = key;
  const box = $('cityPlace'), mini = $('cityPlaceMini');
  if (!near || !$('cityPc').classList.contains('hidden')) { box.classList.add('hidden'); mini.classList.add('hidden'); $('cityPlaceActions').textContent = ''; return; }
  const { name, note, acts } = placeActions(near.type, near);
  $('cityPlaceName').textContent = name;
  $('cityPlaceNote').textContent = note;
  $('cityPlaceIcon').innerHTML = `<i data-lucide="${PLACE_ICON[near.type] || 'building-2'}" class="w-4 h-4"></i>`;
  const wrap = $('cityPlaceActions');
  wrap.textContent = '';
  for (const a of acts) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'city-act' + (a.main ? ' is-main' : '');
    b.disabled = a.disabled || !a.onClick;
    b.innerHTML = `<span>${esc(a.label)}</span>${a.main && !coarse && !b.disabled ? '<span class="city-kbd" aria-hidden="true">E</span>' : ''}`;
    if (a.onClick) b.addEventListener('click', a.onClick);
    wrap.appendChild(b);
  }
  const shown = Office.placeShown(S.placeHidden, placeId(near));
  box.classList.toggle('hidden', !shown);
  // спрятанная подсказка: маленькая кнопка, чтобы вернуть её мышью или пальцем
  $('cityPlaceMiniName').textContent = name;
  mini.classList.toggle('hidden', shown);
  mini.classList.toggle('flex', !shown);
  icons();
}
$('cityPlaceHide').addEventListener('click', togglePlace);
$('cityPlaceMini').addEventListener('click', togglePlace);

function send(msg) {
  if (!room.api || !S.live) { toast('Онлайн-комната офиса пока не включена.'); return; }
  room.api.send(msg);
}

// ---------- сообщения комнаты ----------
function onRoom(m) {
  if (m.t === 'welcome') {
    S.prefs = m.prefs || { noUrgent: false };
    if (m.seats) seatsFromRoom(m.seats);
    setTimeout(tellSeats, 500); // сотрудник: напомнить комнате число мест
    if (m.name) { S.name = m.name; }
    // Внешность: на сервере — главная; если там ещё пусто, а в браузере выбрана — отправим
    if (Array.isArray(m.look)) applyMyLook(m.look);
    else if (S.look && room.api) room.api.send({ t: 'look', look: S.look });
    S.locks = {}; // переподключились: свой замок снят (сервер забыл прежнее соединение), чужие — из списка людей
    for (const pl of m.players || []) {
      if (pl.lock) S.locks[pl.lock] = pl.id;
      const p = personFor(pl.id, pl.guest ? `${pl.name} · ${tr('гость')}` : pl.name);
      if (Array.isArray(pl.look)) setPersonLook(p.mesh, pl.look);
      p.live = true;
      p.walk = null;
      const pos = pl.pos || { x: tower.door.x, z: tower.door.z, r: 0, l: 0 };
      p.target = pos; p.mesh.position.set(pos.x, floorAt(localLevel(pos.l)), pos.z); p.lv = localLevel(pos.l);
      if (voice && pl.voice) voice.setPeer(pl.id, pl.voice);
      if (pl.show && pl.show.kind) S.shows.set(pl.id, pl.show); else S.shows.delete(pl.id);
      if (pl.face && pl.face.sid) S.faces.set(pl.id, pl.face); else S.faces.delete(pl.id);
      if (pl.rec) S.recs.set(pl.id, pl.rec); else S.recs.delete(pl.id);
      if (pl.recNo) S.recNo.set(pl.id, pl.recNo); else S.recNo.delete(pl.id);
    }
    // переподключились: напомнить, что я показываю или пишу
    if (S.myShow && S.myShow.sid) room.api.send({ t: 'show', room: S.myShow.room, kind: S.myShow.kind, sid: S.myShow.sid });
    if (S.myRec) room.api.send({ t: 'rec', room: S.myRec.room, on: true });
    // камера — через секунду: у показа и камеры свой лимит, но не будем дразнить сервер
    if (S.myFace && S.myFace.sid) { const f = S.myFace; setTimeout(() => { if (S.myFace === f) sendFace(f); }, 600); }
    sendPos(); // сразу сказать, где я: иначе меня не видно, пока не пошевелюсь
    syncShows(); paintRec();
    applyLocks();
    if (voice) voice.reannounce();
    renderPlace(true);
  }
  if (m.t === 'err') { toast(m.text || 'Не получилось.'); }
  if (m.t === 'lock') onLockMsg(m);
  if (m.t === 'glass') { if (S.board) S.board.officeGlass = m.glass; applyGlass(); renderPlace(true); }
  if (m.t === 'knock') onKnock(m);
  if (m.t === 'seats') seatsFromRoom(m.n);
  if (m.t === 'knockAns') onKnockAns(m);
  if (m.t === 'knockSent') toast(m.kind === 'knock' ? 'Постучали. Ждём ответа…' : m.kind === 'meet' ? 'Позвали в переговорную. Ждём ответа…' : 'Позвали к вам в кабинет. Ждём ответа…');
  if (m.t === 'task') onTaskPing(m);
  if (m.t === 'meet') onMeetPing(m);
  if (m.t === 'taskSent') toast(m.live ? 'Задача поставлена, коллега увидел её в офисе.' : m.tg ? 'Задача поставлена, уведомление ушло в Telegram.' : 'Задача поставлена. Коллега увидит её в «Моих задачах».');
  if (m.t === 'urgentOk') { closeSheet(); toast(`Срочное для ${S.pendingUrgent || 'коллеги'} ушло в Telegram.`); }
  if (m.t === 'prefs') { S.prefs = { noUrgent: !!m.noUrgent }; toast(m.noUrgent ? 'Срочные сообщения из офиса выключены.' : 'Срочные сообщения из офиса включены.'); }
  if (m.t === 'join') {
    const p = personFor(m.id, m.guest ? `${m.name} · ${tr('гость')}` : m.name);
    if (m.guest && isBoss()) toast(`${tr('Гость в офисе')}: ${m.name}`);
    if (Array.isArray(m.look)) setPersonLook(p.mesh, m.look);
    p.live = true; p.walk = null;
    p.target = { x: tower.door.x, z: tower.door.z, r: Math.PI, l: 0 }; p.mesh.position.set(tower.door.x, 0, tower.door.z); p.lv = 0;
  }
  if (m.t === 'gameCast') { gotCast(m.from, m.cast); return; }
  if (m.t === 'leave') { dropLocksOf(m.id); S.casts.delete(m.id); drawChill(); const p = S.people.get(m.id); if (p) p.live = false; if (voice) voice.removePeer(m.id); S.heardBy.delete(m.id); S.shows.delete(m.id); S.faces.delete(m.id); S.recs.delete(m.id); S.recNo.delete(m.id); syncShows(); paintRec(); }
  if (m.t === 'voice' && voice && m.id !== S.uid) voice.setPeer(m.id, m);
  if (m.t === 'hear' && m.id !== S.uid) S.heardBy.set(m.id, new Set(Array.isArray(m.ids) ? m.ids : []));
  if (m.t === 'show' || m.t === 'showStop') onShowMsg(m);
  if (m.t === 'rec' || m.t === 'recNo' || m.t === 'recStop') onRecMsg(m);
  if (m.t === 'face') onFaceMsg(m);
  if (m.t === 'gameNo' && games() && !gamesUi.declined(m)) toast(`${m.name || personName(m.from)} ${tr('сел(а) за ваш столик, но выбрал(а) игру с ИИ.')}`);
  if (m.t === 'pos') { const p = personFor(m.id); p.live = true; p.walk = null; p.target = m; }
  if (m.t === 'look') {
    if (m.id === S.uid || m.id === 'me') { applyMyLook(m.look); toast('Внешность сохранена, коллеги видят её так же.'); } else setPersonLook(personFor(m.id).mesh, m.look);
  }
  if (m.t === 'name') {
    if (m.id === S.uid || m.id === 'me') { S.name = m.name; toast('Имя в офисе сохранено.'); } else personFor(m.id, m.name);
  }
}

function setNet(state, text) {
  S.live = state === 'on';
  const el = $('cityNet');
  el.classList.toggle('hidden', state === 'on' || !LIVE);
  el.textContent = state === 'connecting' ? 'Подключаюсь к офису…' : (text || '');
  renderPlace(true);
}

// ---------- боковые панели ----------
function openSheet(title, html) {
  $('citySheetTitle').textContent = title;
  $('citySheetBody').innerHTML = html;
  $('citySheet').classList.remove('hidden');
  icons();
}
function closeSheet() {
  $('citySheet').classList.add('hidden');
  $('citySheet').classList.remove('city-sheet-wide');
  // примеряли внешность и не сохранили — вернуть прежнюю
  if (S.lookDraft) { if (S.me) setPersonLook(S.me, S.lookDraft.saved); S.lookDraft = null; }
  if (S.cabDraft) { const { saved, i } = S.cabDraft; S.cabDraft = null; if (S.office && S.office.setLook) S.office.setLook(i, saved.look, saved.img); }
  stopEditing();
}
/** Камера вернулась за спину героя, как было до редактора */
function stopEditing() {
  if (!S.editing) return;
  const was = S.editing;
  S.editing = null;
  cam.dist = was.dist; cam.pitch = was.pitch; cam.yaw = S.rot + Math.PI;
  applyCam();
}

/** Редактор внешности: цвета — кружками, фасоны — кнопками; group — какая вкладка */
function lookEditorHtml(look, group) {
  // порядок: pos у части (пол — первым), иначе как в списке; цвет аксессуара виден, только когда он надет
  const rows = Look.PARTS.map((part, i) => [part, i])
    .filter(([part]) => part.group === group && (part.colorOf === undefined || look[part.colorOf] > 0))
    .sort((a, b) => (a[0].pos ?? a[1]) - (b[0].pos ?? b[1]));
  return rows.map(([part, i]) => `
    <div class="mt-3 first:mt-0">
      <div class="text-xs text-gray-500 mb-1.5">${esc(part.name)}: <span class="font-medium text-gray-800 dark:text-gray-200">${esc(part.options[look[i]].name)}</span></div>
      <div class="flex flex-wrap gap-1.5">${part.options.map((o, k) => (i === 1 && !Look.hairOk(look[Look.BODY], k) ? '' : o.gift && !S.giftSanta && look[i] !== k ? '' : o.color
    ? `<button type="button" data-part="${i}" data-opt="${k}" title="${esc(o.name)}" aria-label="${esc(o.name)}" aria-pressed="${look[i] === k}" class="${part.colorOf !== undefined ? 'w-7 h-7' : 'w-8 h-8'} rounded-full border-2 transition ${look[i] === k ? 'border-blue-600 ring-2 ring-blue-500/30 scale-110' : 'border-white dark:border-gray-700 shadow hover:scale-105'}" style="background:${o.color}"></button>`
    : `<button type="button" data-part="${i}" data-opt="${k}" aria-pressed="${look[i] === k}" class="h-8 px-2.5 rounded-lg text-sm transition ${look[i] === k ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700'}">${esc(o.name)}</button>`)).join('')}</div>
    </div>`).join('');
}
const LOOK_TABS = [['face', 'Лицо', 'smile'], ['clothes', 'Одежда', 'shirt'], ['acc', 'Аксессуары', 'glasses'], ['profile', 'Профиль', 'settings-2']];
$('citySheetClose').addEventListener('click', closeSheet);

// ---------- «Обустроить кабинет»: свет, стены, мебель, картина (boards/{id}/cabinets/{uid}) ----------
const cabKey = () => `blocko_office_cabinet_${S.uid || 'demo'}`;
const cabRef = (uid) => (DEMO || !db || !S.boardId ? null : db.collection('boards').doc(S.boardId).collection('cabinets').doc(uid));
const picImg = (data, onLoad) => { const im = new Image(); im.onload = () => onLoad(im); im.src = data; };
/** Настройки кабинетов проекта: у каждого свой документ, видят все участники */
async function loadCabinets() {
  S.cabLooks = new Map();
  S.cabApplied = '';
  const put = (uid, raw) => {
    const look = CabK.normCabinet(raw);
    const rec = { look, img: null };
    S.cabLooks.set(uid, rec);
    if (look.pic === 'own') picImg(look.picData, (im) => { rec.img = im; S.cabApplied = ''; applyLooks(); });
  };
  if (!CabK) return;
  if (DEMO) {
    try { const raw = JSON.parse(localStorage.getItem(cabKey()) || 'null'); if (raw) put(S.uid, raw); } catch (e) { /* по умолчанию */ }
  } else if (db && S.boardId) {
    const boardId = S.boardId;
    try {
      const snap = await db.collection('boards').doc(boardId).collection('cabinets').get();
      if (boardId !== S.boardId) return;
      snap.forEach((d) => put(d.id, d.data()));
    } catch (e) { /* кабинеты по умолчанию */ }
  }
  S.cabApplied = '';
  applyLooks();
}
/** Применить настройки к кабинетам этажа: у кого какой кабинет — по S.cabOf */
function applyLooks(force) {
  const r = S.office;
  if (!r || !r.setLook || !CabK || !S.cabLooks) return;
  const key = (S.cabUid || []).join('|');
  if (!force && key === S.cabApplied) return;
  S.cabApplied = key;
  r.desks.forEach((d) => {
    const uid = S.cabUid[d.i];
    if (uid === S.uid && S.cabDraft) return; // идёт примерка
    const rec = uid ? S.cabLooks.get(uid) : null;
    r.setLook(d.i, rec ? rec.look : CabK.DEF, rec ? rec.img : null);
  });
}
/** Своя картинка для картины: уменьшить и сжать, чтобы влезла в 200 КБ */
function shrinkPicture(file) {
  return new Promise((resolve, reject) => {
    if (!file || !/^image\//.test(file.type)) { reject(new Error('type')); return; }
    const url = URL.createObjectURL(file);
    const im = new Image();
    im.onload = () => {
      URL.revokeObjectURL(url);
      const k = Math.min(1, 720 / Math.max(im.width, im.height));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(im.width * k)); c.height = Math.max(1, Math.round(im.height * k));
      c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
      for (const q of [0.82, 0.7, 0.55, 0.4, 0.3]) {
        const data = c.toDataURL('image/jpeg', q);
        if (data.length <= CabK.PIC_MAX) { resolve(data); return; }
      }
      reject(new Error('size'));
    };
    im.onerror = () => { URL.revokeObjectURL(url); reject(new Error('read')); };
    im.src = url;
  });
}
function cabinetHtml(v) {
  const row = (title, list, field, swatch) => `<div class="mt-4 first:mt-0"><div class="text-xs text-gray-500 mb-1.5">${title}</div><div class="flex flex-wrap gap-1.5">${list.map((o) => {
    const on = v[field] === o.id;
    return swatch
      ? `<button type="button" data-f="${field}" data-v="${o.id}" title="${esc(o.name)}" aria-label="${esc(o.name)}" aria-pressed="${on}" class="w-9 h-9 rounded-full border-2 transition ${on ? 'border-blue-600 ring-2 ring-blue-500/30 scale-110' : 'border-white dark:border-gray-700 shadow hover:scale-105'}" style="background:#${o.color.toString(16).padStart(6, '0')}"></button>`
      : `<button type="button" data-f="${field}" data-v="${o.id}" aria-pressed="${on}" class="h-9 px-3 rounded-lg text-sm transition ${on ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700'}">${esc(o.name)}</button>`;
  }).join('')}</div></div>`;
  return `${row('Свет', CabK.LIGHTS, 'light')}
    <div class="mt-3 flex items-center gap-3"><span class="text-xs text-gray-500 w-16">Яркость</span><input id="cabBright" type="range" min="1" max="5" step="1" value="${v.bright}" class="flex-1" aria-label="Яркость света" /></div>
    ${row('Цвет стены', CabK.WALLS, 'wall', true)}
    ${row('Отделка стены', CabK.MATERIALS, 'mat')}
    ${row('Мебель', CabK.SETS, 'set')}
    ${row('Картина', CabK.PICTURES.filter((p) => p.id !== 'own'), 'pic')}
    ${v.pic === 'photo' ? '<button type="button" data-act="reroll" class="mt-2 h-9 px-3 rounded-lg text-sm bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 flex items-center gap-1.5"><i data-lucide="shuffle" class="w-4 h-4"></i><span>Другое фото</span></button>' : ''}
    <div class="mt-2 flex items-center gap-2"><label class="h-9 px-3 rounded-lg text-sm cursor-pointer flex items-center gap-1.5 ${v.pic === 'own' ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700'}"><i data-lucide="image-plus" class="w-4 h-4"></i><span>${v.pic === 'own' ? 'Своя картинка' : 'Загрузить свою'}</span><input id="cabPicFile" type="file" accept="image/png,image/jpeg,image/webp" class="hidden" /></label>
    <span id="cabPicErr" class="text-xs text-red-500"></span></div>
    ${clocksHtml(v.clocks || [])}`;
}
/** Настенные часы в «Обустроить кабинет»: город или пояс и вид у каждых, до трёх */
function clocksHtml(list) {
  const sel = 'h-9 rounded-lg bg-gray-100 dark:bg-gray-800 border-0 text-sm px-2 min-w-0';
  const cities = CabK.ZONES.filter((z) => !z.id.startsWith('Etc/'));
  const utc = CabK.ZONES.filter((z) => z.id.startsWith('Etc/'));
  const opt = (id, name, cur) => `<option value="${esc(id)}"${id === cur ? ' selected' : ''}>${esc(name)}</option>`;
  const rows = list.map((c, n) => {
    const known = c.tz === 'local' || CabK.ZONES.some((z) => z.id === c.tz);
    return `<div class="flex items-center gap-1.5 mb-1.5">
      <select data-clk="tz" data-n="${n}" class="${sel} flex-1" aria-label="Город или часовой пояс, часы ${n + 1}">
        ${opt('local', `Моё время (${CabK.zoneCity(CabK.deviceTz())})`, c.tz)}
        ${known ? '' : opt(c.tz, CabK.zoneCity(c.tz), c.tz)}
        <optgroup label="Города">${cities.map((z) => opt(z.id, z.city, c.tz)).join('')}</optgroup>
        <optgroup label="Часовые пояса">${utc.map((z) => opt(z.id, z.city, c.tz)).join('')}</optgroup>
      </select>
      <select data-clk="style" data-n="${n}" class="${sel} w-40" aria-label="Вид часов ${n + 1}">${CabK.CLOCK_STYLES.map((st) => opt(st.id, st.name, c.style)).join('')}</select>
      <button type="button" data-clk-del="${n}" class="h-9 w-9 shrink-0 rounded-lg bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 flex items-center justify-center" title="Снять часы со стены" aria-label="Снять часы ${n + 1} со стены"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>`;
  }).join('');
  const add = list.length < CabK.CLOCKS_MAX
    ? `<button type="button" data-clk-add class="h-9 px-3 rounded-lg text-sm bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700 flex items-center gap-1.5"><i data-lucide="plus" class="w-4 h-4"></i><span>${list.length ? 'Добавить ещё часы' : 'Повесить часы'}</span></button>`
    : '';
  return `<div id="cabClocks" class="mt-4"><div class="text-xs text-gray-500 mb-1.5">Настенные часы · до ${CabK.CLOCKS_MAX}, под каждыми подпись города</div>${rows}${add}</div>`;
}
/** «Моё время» сохраняется как пояс этого устройства, чтобы коллеги видели ваше время, а не своё */
const fixLocal = (look) => ({ ...look, clocks: (look.clocks || []).map((c) => (c.tz === 'local' ? { ...c, tz: CabK.deviceTz() } : c)) });
function openCabinetSetup() {
  const i = myCab();
  const r = S.office;
  if (!CabK || !r || !r.setLook) return;
  if (i < 0) { toast('Своего кабинета пока нет: мест в проекте меньше, чем людей.'); return; }
  const rec = (S.cabLooks && S.cabLooks.get(S.uid)) || { look: CabK.DEF, img: null };
  const saved = { look: { ...rec.look }, img: rec.img };
  const draft = { look: { ...rec.look }, img: rec.img };
  S.cabDraft = { saved, i };
  openSheet('Обустроить кабинет', `<p class="text-sm text-gray-500 mb-3">Кабинет меняется сразу, коллеги увидят его после сохранения.</p><div id="cabSetup"></div>
    <div class="city-sheet-foot">
      <button id="cabUndo" type="button" class="h-10 w-10 rounded-xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center" title="Вернуть как было" aria-label="Вернуть как было"><i data-lucide="undo-2" class="w-4 h-4"></i></button>
      <button id="cabSave" type="button" class="flex-1 h-10 rounded-xl bg-blue-600 text-white font-semibold disabled:opacity-50">Сохранить кабинет</button>
    </div>`);
  const box = $('cabSetup');
  const same = () => JSON.stringify(draft.look) === JSON.stringify(saved.look);
  const redraw = () => {
    box.innerHTML = cabinetHtml(draft.look);
    icons();
    r.setLook(i, draft.look, draft.img);
    $('cabSave').disabled = same();
    $('cabSave').textContent = same() ? 'Кабинет сохранён' : 'Сохранить кабинет';
    $('cabUndo').disabled = same();
  };
  box.addEventListener('click', (ev) => {
    const clocks = (draft.look.clocks || []).map((c) => ({ ...c }));
    const add = ev.target.closest('[data-clk-add]');
    const del = ev.target.closest('[data-clk-del]');
    if (add || del) {
      if (add) {
        const used = new Set(clocks.map((c) => c.tz));
        const next = ['local', 'Europe/London', 'America/New_York', 'Asia/Tokyo'].find((tz) => !used.has(tz)) || 'Etc/UTC';
        clocks.push({ tz: next, style: clocks.length ? clocks[clocks.length - 1].style : 'classic' });
      } else clocks.splice(Number(del.dataset.clkDel), 1);
      draft.look = CabK.normCabinet({ ...draft.look, clocks });
      redraw();
      return;
    }
    // случайное фото: «Другое фото» — новый seed
    if (ev.target.closest('[data-act="reroll"]')) {
      draft.look = CabK.normCabinet({ ...draft.look, pic: 'photo', picSeed: Math.random().toString(36).slice(2, 12) });
      redraw();
      return;
    }
    const b = ev.target.closest('[data-f]');
    if (!b) return;
    draft.look[b.dataset.f] = b.dataset.v;
    if (b.dataset.f === 'pic') { draft.look.picData = ''; draft.img = null; }
    draft.look = CabK.normCabinet(draft.look);
    redraw();
  });
  box.addEventListener('input', (ev) => {
    if (ev.target.id !== 'cabBright') return;
    draft.look = CabK.normCabinet({ ...draft.look, bright: Number(ev.target.value) });
    r.setLook(i, draft.look, draft.img);
    $('cabSave').disabled = same(); $('cabUndo').disabled = same();
  });
  box.addEventListener('change', async (ev) => {
    const k = ev.target.dataset && ev.target.dataset.clk;
    if (k) {
      const clocks = (draft.look.clocks || []).map((c) => ({ ...c }));
      const n = Number(ev.target.dataset.n);
      if (clocks[n]) clocks[n][k] = ev.target.value;
      draft.look = CabK.normCabinet({ ...draft.look, clocks });
      redraw();
      return;
    }
    if (ev.target.id !== 'cabPicFile') return;
    const file = ev.target.files && ev.target.files[0];
    try {
      const data = await shrinkPicture(file);
      picImg(data, (im) => { draft.look = CabK.normCabinet({ ...draft.look, pic: 'own', picData: data }); draft.img = im; redraw(); });
    } catch (e) {
      const el = $('cabPicErr');
      if (el) el.textContent = e.message === 'type' ? 'Нужна картинка: JPG, PNG или WebP.' : 'Не получилось прочитать картинку. Попробуйте другую.';
    }
  });
  $('cabUndo').addEventListener('click', () => { draft.look = { ...saved.look }; draft.img = saved.img; redraw(); });
  $('cabSave').addEventListener('click', async () => {
    const look = CabK.normCabinet(fixLocal(draft.look));
    $('cabSave').disabled = true;
    try {
      const ref = cabRef(S.uid);
      if (ref) await ref.set({ ...look, updatedAt: Date.now() });
      else localStorage.setItem(cabKey(), JSON.stringify(look));
    } catch (e) {
      toast(e && e.code === 'permission-denied' ? 'Нет прав сохранить кабинет в этом проекте.' : 'Кабинет не сохранился. Проверьте интернет и нажмите ещё раз.');
      $('cabSave').disabled = false;
      return;
    }
    if (!S.cabLooks) S.cabLooks = new Map();
    S.cabLooks.set(S.uid, { look, img: draft.img });
    saved.look = { ...look }; saved.img = draft.img;
    draft.look = { ...look };
    toast('Кабинет сохранён.');
    redraw();
  });
  redraw();
}

// Коллеги: список в шторке «Онлайн» (office-drawers.js)
function peopleHtml() {
  const now = Date.now();
  const list = Array.from(S.people.values()).map((p) => ({ p, st: statusOf(p, now) }));
  const order = { city: 0, desk: 1, lk: 2, away: 3 };
  list.sort((a, b) => order[a.st] - order[b.st] || String(a.p.name).localeCompare(String(b.p.name), 'ru'));
  const mineBtn = BS && !DEMO ? `<button type="button" data-status-entry class="city-row w-full text-left mb-2 rounded-xl border border-gray-200 dark:border-gray-700 px-3 hover:bg-gray-50 dark:hover:bg-gray-800">
      <span class="text-lg" aria-hidden="true" data-status-emoji>🙂</span>
      <span class="flex-1 min-w-0"><span class="block font-medium">Мой статус</span><span data-status-label class="block text-xs text-gray-500 truncate">Поставить статус</span></span>
    </button>` : '';
  const teamBtn = WD && !DEMO && S.board && S.board.owner === S.uid ? `<button type="button" data-wd-team class="city-row w-full text-left mb-2 rounded-xl border border-gray-200 dark:border-gray-700 px-3 hover:bg-gray-50 dark:hover:bg-gray-800">
      <span class="text-lg" aria-hidden="true">📋</span>
      <span class="flex-1 min-w-0"><span class="block font-medium">Команда сегодня и отчёты</span><span class="block text-xs text-gray-500 truncate">Кто в работе, что сделано за день</span></span>
    </button>` : '';
  return mineBtn + teamBtn + (list.length ? list.map(({ p }) => `
    <div class="city-row">
      <span class="city-dot" style="background:${dotOf(p, now)}"></span>
      <span class="flex-1 min-w-0"><span class="block font-medium truncate">${esc(p.name)}</span><span class="block text-xs text-gray-500">${esc(statusLine(p))}</span></span>
      ${canCall() ? `<button type="button" class="w-9 h-9 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 flex items-center justify-center" data-call="${esc(p.uid)}" title="Позвонить" aria-label="Позвонить ${esc(p.name)}"><i data-lucide="phone" class="w-4 h-4 text-emerald-500"></i></button>` : ''}
      <button type="button" class="w-9 h-9 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 flex items-center justify-center" data-msg="${esc(p.uid)}" title="Написать" aria-label="Написать ${esc(p.name)}"><i data-lucide="message-circle" class="w-4 h-4 text-blue-500"></i></button>
    </div>`).join('') : '<p class="city-empty">В этом проекте пока только вы.</p>');
}
function bindPeople(root) {
  if (BS) BS.paint(); // кнопка «Мой статус» открывает окно статуса сама (status.js)
  const tb = root.querySelector('[data-wd-team]');
  if (tb) tb.addEventListener('click', () => WD.openTeam(S.boardId, 'now'));
  root.querySelectorAll('[data-msg]').forEach((b) => b.addEventListener('click', () => openMessage(b.dataset.msg)));
  root.querySelectorAll('[data-call]').forEach((b) => b.addEventListener('click', () => callPerson(b.dataset.call)));
}
/** Сколько в сети: коллеги в офисе, за доской или в кабинете, и вы */
function onlineCount(now) {
  let n = S.uid ? 1 : 0;
  for (const p of S.people.values()) if (statusOf(p, now) !== 'away') n += 1;
  return n;
}
/** Кто какую задачу открыл на доске прямо сейчас */
function workingNow() {
  const now = Date.now();
  const out = [];
  for (const p of S.people.values()) if (statusOf(p, now) === 'desk' && p.card) out.push({ name: p.name, card: p.card });
  return out;
}

// Звонок 1 на 1 коллеге по проекту (direct-call.js): напрямую, бесплатно
function canCall() { return !DEMO && !!(window.BlockoDirectCall && window.BlockoDirectCall.supported()); }
function callPerson(uid) {
  const p = S.people.get(uid);
  if (!p || !canCall()) return;
  window.BlockoDirectCall.call(uid, { name: p.name, boardId: S.boardId });
}

const hideCard = () => { try { return localStorage.getItem(HIDE_CARD_KEY) === '1'; } catch (e) { return false; } };
$('cityMeBtn').addEventListener('click', () => {
  const saved = Look.normLook(S.look, S.uid || 'me');
  const draft = saved.slice();
  let tab = 'face';
  openSheet('Мой герой', `
    <div id="cityLookTabs" class="city-tabs" role="tablist">${LOOK_TABS.map(([id, name, icon]) => `<button type="button" role="tab" data-tab="${id}" class="city-tab"><i data-lucide="${icon}" class="w-4 h-4"></i><span>${name}</span></button>`).join('')}</div>
    <div id="cityLook" class="mt-3"></div>
    <div id="cityProfile" class="mt-3 hidden">
      <label class="block text-xs font-medium text-gray-500 mb-1" for="cityNick">Имя в офисе (в Blocko остаётся прежним)</label>
      <div class="flex gap-2">
        <input id="cityNick" maxlength="24" value="${esc(S.name)}" class="flex-1 min-w-0 h-10 rounded-xl bg-gray-100 dark:bg-gray-800 px-3 outline-none focus:ring-4 focus:ring-blue-500/20" />
        <button id="cityNickSave" type="button" class="h-10 px-3 rounded-xl bg-blue-600 text-white font-semibold">Сохранить</button>
      </div>
      ${canSetPlasma() && !GUEST ? '<div class="mt-4 font-medium">Логотип в кабинете руководителя</div><div id="cityLogoBox" class="mt-2"></div><div class="mt-4 font-medium">Книга на столике у дивана</div><div id="cityBookBox" class="mt-2"></div><div class="mt-4 font-medium">Часы на фасаде</div><label class="mt-2 flex items-start gap-3"><input id="cityClockName" type="checkbox" class="mt-1 w-4 h-4" /><span>Время и название проекта по очереди</span></label><label class="mt-2 flex items-start gap-3"><input id="cityNewYear" type="checkbox" class="mt-1 w-4 h-4" /><span>Новогоднее оформление двора и здания (каждый год с 20 декабря по 15 января)</span></label>' : ''}
      <div class="mt-4 font-medium">Что видят коллеги</div>
      <label class="mt-2 flex items-start gap-3"><input id="cityShowCard" type="checkbox" class="mt-1 w-4 h-4" ${hideCard() ? '' : 'checked'} />
        <span>Показывать на моём мониторе название задачи, которую я открыл на доске</span></label>
      <label class="mt-2 flex items-start gap-3"><input id="cityUrgent" type="checkbox" class="mt-1 w-4 h-4" ${S.prefs.noUrgent ? '' : 'checked'} ${S.live ? '' : 'disabled'} />
        <span>Принимать срочные сообщения из офиса в Telegram</span></label>
      <div class="mt-4 font-medium">Свет в офисе <span class="text-xs font-normal text-gray-500">— только у вас</span></div>
      <div id="cityLightBtns" class="mt-2 grid grid-cols-3 gap-2">
        <button type="button" data-light="on" class="h-10 rounded-xl bg-gray-100 dark:bg-gray-800 font-medium flex items-center justify-center gap-1.5"><i data-lucide="lightbulb" class="w-4 h-4"></i><span>Включить</span></button>
        <button type="button" data-light="dim" class="h-10 rounded-xl bg-gray-100 dark:bg-gray-800 font-medium flex items-center justify-center gap-1.5"><i data-lucide="sun-dim" class="w-4 h-4"></i><span>Приглушить</span></button>
        <button type="button" data-light="off" class="h-10 rounded-xl bg-gray-100 dark:bg-gray-800 font-medium flex items-center justify-center gap-1.5"><i data-lucide="lightbulb-off" class="w-4 h-4"></i><span>Выключить</span></button>
      </div>
      <label class="mt-3 flex items-center gap-3 text-sm"><span class="shrink-0 text-gray-500">Яркость</span>
        <input id="cityLightLevel" type="range" min="0" max="100" step="5" class="flex-1 accent-blue-600" aria-label="Яркость света в офисе" />
        <span id="cityLightPct" class="w-10 text-right tabular-nums text-gray-500"></span></label>
      <div class="mt-4 font-medium">Графика <span class="text-xs font-normal text-gray-500">— только на этом устройстве</span></div>
      <div id="cityGfxBtns" class="mt-2 grid gap-2" style="grid-template-columns:repeat(4,minmax(0,1fr))">
        <button type="button" data-gfx="auto" class="h-10 rounded-xl bg-gray-100 dark:bg-gray-800 font-medium text-sm">Авто</button>
        <button type="button" data-gfx="low" class="h-10 rounded-xl bg-gray-100 dark:bg-gray-800 font-medium text-sm">Минимум</button>
        <button type="button" data-gfx="mid" class="h-10 rounded-xl bg-gray-100 dark:bg-gray-800 font-medium text-sm">Средне</button>
        <button type="button" data-gfx="high" class="h-10 rounded-xl bg-gray-100 dark:bg-gray-800 font-medium text-sm">Максимум</button>
      </div>
      <p id="cityGfxNote" class="mt-2 text-xs text-gray-500"></p>
      <p class="mt-4 text-xs text-gray-500">${coarse ? 'Управление: джойстик слева внизу — идти, пальцем по экрану — осмотреться, кнопка с человечком — камера от 3-го или 1-го лица.' : 'Управление: WASD или стрелки — идти, Shift — бегом, мышью или пальцем — осмотреться, C — камера от 3-го или 1-го лица, E — действие рядом.'}</p>
    </div>
    <div class="city-sheet-foot">
      <button id="cityLookRandom" type="button" class="h-10 px-3 rounded-xl bg-gray-100 dark:bg-gray-800 font-medium flex items-center gap-1.5" title="Случайная внешность"><i data-lucide="shuffle" class="w-4 h-4"></i><span>Случайно</span></button>
      <button id="cityLookUndo" type="button" class="h-10 w-10 rounded-xl bg-gray-100 dark:bg-gray-800 flex items-center justify-center" title="Вернуть как было" aria-label="Вернуть как было"><i data-lucide="undo-2" class="w-4 h-4"></i></button>
      <button id="cityLookSave" type="button" class="flex-1 h-10 rounded-xl bg-blue-600 text-white font-semibold disabled:opacity-50">Сохранить внешность</button>
    </div>`);
  $('citySheet').classList.add('city-sheet-wide');
  // камера встаёт перед героем; от 1-го лица на время редактора он снова виден
  if (!S.editing) S.editing = { dist: cam.dist, pitch: cam.pitch };
  if (S.me) S.me.visible = true;
  $('cityNickSave').addEventListener('click', () => { send({ t: 'name', name: $('cityNick').value }); toast('Имя сохранено.'); });
  // логотип за спиной руководителя: меняет руководитель прямо здесь (то же, что нажать на логотип в кабинете)
  const logoBox = $('cityLogoBox');
  const paintLogoBox = () => {
    if (!logoBox || !BW() || !S.board) return;
    logoBox.innerHTML = logoFormHtml();
    if (window.lucide) window.lucide.createIcons();
    bindLogoForm((saved) => { paintLogoBox(); if (saved) toast('Логотип в кабинете обновлён.'); });
  };
  paintLogoBox();
  // книга на столике: какую ссылку она открывает — меняет руководитель здесь же
  const bookBox = $('cityBookBox');
  const paintBookBox = () => {
    if (!bookBox || !BW() || !S.board) return;
    bookBox.innerHTML = bookFormHtml();
    bindBookForm((saved) => { paintBookBox(); if (saved) toast('Ссылка книги сохранена.'); });
  };
  paintBookBox();
  // часы на фасаде: время и название по очереди — включает руководитель
  const nyBox = $('cityNewYear');
  if (nyBox) {
    nyBox.checked = !(S.board && S.board.officeNewYear === false);
    nyBox.addEventListener('change', async () => {
      const on = nyBox.checked;
      if (S.board) S.board.officeNewYear = on ? null : false;
      toast(on ? 'Новогоднее оформление включено: с 20 декабря по 15 января.' : 'Новогоднее оформление выключено.');
      if (DEMO || !S.boardId) return;
      try { await db.collection('boards').doc(S.boardId).update({ officeNewYear: on ? firebase.firestore.FieldValue.delete() : false, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }); }
      catch (e) { toast('Не получилось сохранить настройку оформления.'); }
    });
  }
  const clockBox = $('cityClockName');
  if (clockBox) {
    clockBox.checked = !!(S.board && S.board.officeClock && S.board.officeClock.name);
    clockBox.addEventListener('change', async () => {
      const on = clockBox.checked;
      if (S.board) S.board.officeClock = on ? { name: true } : null;
      toast(on ? 'На фасаде: время и название проекта по очереди.' : 'На фасаде: только время.');
      if (DEMO || !S.boardId) return;
      try { await db.collection('boards').doc(S.boardId).update({ officeClock: on ? { name: true } : firebase.firestore.FieldValue.delete(), updatedAt: firebase.firestore.FieldValue.serverTimestamp() }); }
      catch (e) { toast('Не получилось сохранить настройку часов.'); }
    });
  }
  // Выбор внешности: герой меняется сразу, сохраняется по кнопке. Закрыли без сохранения — вернётся прежняя
  const lookBox = $('cityLook');
  const changed = () => draft.some((v, i) => v !== saved[i]);
  const redraw = () => {
    const prof = tab === 'profile';
    lookBox.classList.toggle('hidden', prof);
    $('cityProfile').classList.toggle('hidden', !prof);
    if (!prof) lookBox.innerHTML = lookEditorHtml(draft, tab);
    $('cityLookTabs').querySelectorAll('[data-tab]').forEach((b) => b.setAttribute('aria-selected', String(b.dataset.tab === tab)));
    $('cityLookSave').disabled = !changed();
    $('cityLookSave').textContent = changed() ? 'Сохранить внешность' : 'Внешность сохранена';
    $('cityLookUndo').disabled = !changed();
    setPersonLook(S.me, draft);
  };
  $('cityLookTabs').addEventListener('click', (ev) => { const b = ev.target.closest('[data-tab]'); if (b) { tab = b.dataset.tab; redraw(); } });
  lookBox.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-part]');
    if (!b) return;
    draft[Number(b.dataset.part)] = Number(b.dataset.opt);
    Look.fitHair(draft); // сменили пол — причёска подстроится
    redraw();
  });
  $('cityLookRandom').addEventListener('click', () => {
    Look.randomLook().forEach((v, i) => { draft[i] = v; });
    redraw();
  });
  $('cityLookUndo').addEventListener('click', () => { saved.forEach((v, i) => { draft[i] = v; }); redraw(); });
  $('cityLookSave').addEventListener('click', () => {
    applyMyLook(draft);
    if (room.api && S.live) room.api.send({ t: 'look', look: S.look }); else toast('Внешность сохранена в этом браузере.');
    saved.splice(0, saved.length, ...draft);
    S.lookDraft = { saved: saved.slice() };
    redraw();
  });
  S.lookDraft = { saved };
  redraw();
  $('cityShowCard').addEventListener('change', (ev) => {
    try { if (ev.target.checked) localStorage.removeItem(HIDE_CARD_KEY); else localStorage.setItem(HIDE_CARD_KEY, '1'); } catch (e) { /* ок */ }
    toast(ev.target.checked ? 'Коллеги увидят, над какой задачей вы работаете.' : 'Название задачи скрыто от коллег.');
  });
  $('cityUrgent').addEventListener('change', (ev) => send({ t: 'urgentOff', off: !ev.target.checked }));
  // свет: кнопки и ползунок
  const paintLight = () => {
    const mode = !S.light.on ? 'off' : S.light.level < 0.45 ? 'dim' : 'on';
    $('cityLightBtns').querySelectorAll('[data-light]').forEach((b) => {
      const act = b.dataset.light === mode;
      b.classList.toggle('bg-blue-600', act); b.classList.toggle('text-white', act);
      b.classList.toggle('bg-gray-100', !act); b.classList.toggle('dark:bg-gray-800', !act);
      b.setAttribute('aria-pressed', String(act));
    });
    $('cityLightLevel').value = String(Math.round(S.light.level * 100));
    $('cityLightLevel').disabled = !S.light.on;
    $('cityLightPct').textContent = S.light.on ? `${Math.round(S.light.level * 100)}%` : tr('выкл');
  };
  $('cityLightBtns').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-light]'); if (!b) return;
    const m = b.dataset.light;
    if (m === 'off') setLight({ on: false, level: S.light.level });
    else if (m === 'dim') setLight({ on: true, level: 0.25 });
    else setLight({ on: true, level: S.light.level < 0.45 ? 0.7 : S.light.level });
    paintLight();
  });
  $('cityLightLevel').addEventListener('input', (ev) => { setLight({ on: true, level: Number(ev.target.value) / 100 }); paintLight(); });
  paintLight();
  // графика: кнопки уровня и пояснение, что меняется
  const paintGfx = () => {
    const pref = gfxPref();
    $('cityGfxBtns').querySelectorAll('[data-gfx]').forEach((b) => {
      const on = b.dataset.gfx === pref;
      b.classList.toggle('bg-blue-600', on); b.classList.toggle('text-white', on);
      b.classList.toggle('bg-gray-100', !on); b.classList.toggle('dark:bg-gray-800', !on);
      b.setAttribute('aria-pressed', String(on));
    });
    $('cityGfxNote').textContent = tr(GFX_NOTE[gfxLevel]) + (pref === 'auto' ? ' ' + tr('Авто снизит графику само, если офис подтормаживает.') : '') + ' ' + tr('Экраны, видео и презентации всегда в полном качестве.');
  };
  $('cityGfxBtns').addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-gfx]'); if (!b) return;
    setGfx(b.dataset.gfx); paintGfx();
  });
  paintGfx();
});

$('cityCam').addEventListener('click', toggleCam);
$('cityMic').addEventListener('click', toggleMic);
$('cityVideo').addEventListener('click', toggleFace);
// Музыка в чилл-зоне: кнопка видна, только когда её слышно
function musicBtn() {
  const b = $('cityMusic'); if (!b) return;
  const near = !!(S.room && S.room.chillAt && S.room.chillAt(S.pos.x, S.pos.z) > 0);
  b.classList.toggle('hidden', !near);
  const off = MUSIC.muted;
  if (b.dataset.off !== String(off)) {
    b.dataset.off = String(off);
    b.title = off ? 'Музыка в чилл-зоне: включить' : 'Музыка в чилл-зоне: выключить';
    b.innerHTML = `<i data-lucide="${off ? 'volume-x' : 'music'}" class="w-5 h-5"></i>`;
    window.lucide && lucide.createIcons();
  }
}
$('cityMusic').addEventListener('click', () => { MUSIC.setMuted(!MUSIC.muted); musicBtn(); toast(MUSIC.muted ? 'Музыка выключена' : 'Играет лёгкий дип-хаус. Слышно только в чилл-зоне'); });

// ---------- офис проекта ----------
/** Построить офис на этаже проекта: столько столов, сколько мест в тарифе */
function buildOffice() {
  const wasIn = !!S.room;
  if (S.office) { for (const d of S.office.desks) setDeskTag(d, ''); S.office.dispose(); }
  const name = Office.officeOf(S.board).name;
  // кабинетов столько, сколько мест: не помещаются — этаж становится больше
  // здание снаружи — по размеру этажа: башня растёт вместе с командой, этаж не свисает над нижними этажами
  { const pl = Office.officePlan(S.seats); world.resizeTower(pl.W, pl.D); }
  S.office = buildRoom(scene, world.walls, floorIdxOf(S.boardId), { name, seats: S.seats, theme: 'light', tower, seed: S.boardId || 'demo' });
  S.myDesk = null;
  updateCabins();
  paintPlates();
  wallKey = '';
  paintWall();
  applyLooks(true);
  drawTeamWall();
  applyGlass(); applyLocks();
  if (wasIn) goOffice(true);
  else S.room = null;
  S.office.setVisible(!!S.room);
}

// ---------- стёкла и замок: переговорная, зал, кабинет директора ----------
// Тонировка хранится в доске (officeGlass), меняет тот, кто внутри; сервер комнаты записывает и рассылает всем.
// Замок — живой: держится, пока закрывший в комнате и в офисе; вышел, ушёл офлайн, закрыл вкладку — снят.
const GLASS_KEYS = ['meeting', 'hall', 'c0', 'street'];
const ROOM_NAME = { meeting: 'Переговорная', hall: 'Зал презентаций', c0: 'Кабинет директора' };
function glassAll() {
  const o = (S.board && S.board.officeGlass) || {};
  const out = {};
  for (const k of GLASS_KEYS) { const n = Number(o[k]); out[k] = Number.isFinite(n) ? Math.max(0, Math.min(1, n)) : 0; }
  return out;
}
const glassOf = (k) => glassAll()[k] || 0;
/** Сильно затемнённая комната: снаружи не видно ни людей, ни силуэтов */
const tintHides = (zone) => (zone === 'meeting' || zone === 'hall' || zone === 'c0') && glassOf(zone) >= 0.5;
const panelKey = (k) => `${Math.round(glassOf(k) * 20)}${S.locks && S.locks[k] ? (S.locks[k] === S.uid ? 'M' : 'L') : ''}${k === 'c0' ? Math.round(glassOf('street') * 20) : ''}`;
function applyGlass() { if (S.office && S.office.setGlass) S.office.setGlass(glassAll()); }
function applyLocks() { if (S.office && S.office.setLocks) S.office.setLocks(S.locks || {}, S.uid, S.zone); }
function onLockMsg(m) {
  if (!S.locks) S.locks = {};
  if (m.on) S.locks[m.room] = m.id;
  else if (S.locks[m.room] === m.id) delete S.locks[m.room];
  applyLocks(); renderPlace(true);
}
function dropLocksOf(uid) {
  let any = false;
  for (const [k, by] of Object.entries(S.locks || {})) if (by === uid) { delete S.locks[k]; any = true; }
  if (any) { applyLocks(); renderPlace(true); }
}
const liveRoom = () => !!(room.api && S.live && !DEMO && !GUEST);
/** Закрыть или открыть дверь изнутри (только в своей комнате; открыть — тот, кто закрыл) */
function setLock(k, on) {
  if (on && S.zone !== k) { toast('Закрыть дверь можно только изнутри.'); return; }
  if (GUEST) { toast('Гостю дверь не закрыть.'); return; }
  if (liveRoom()) room.api.send({ t: 'lock', room: k, on: !!on });
  // сразу у себя, не дожидаясь ответа; сервер разошлёт остальным (и откажет, если уже закрыто)
  onLockMsg({ id: S.uid, room: k, on: !!on });
}
function toggleLock(k) {
  const by = S.locks && S.locks[k];
  if (by && by !== S.uid) { toast(tr('Дверь закрыл(а) {0}. Откроется, когда выйдет.').replace('{0}', personName(by))); return; }
  setLock(k, !by);
  if (!by) toast('Дверь закрыта изнутри. Откроется сама, когда вы выйдете.');
}
let glassTimer = 0;
/** Тонировка: k — meeting | hall | c0 | street, lv 0…1. Только изнутри комнаты (street — из кабинета директора) */
function setGlassLevel(k, lv) {
  const inside = k === 'street' ? 'c0' : k;
  if (S.zone !== inside) { toast('Пульт работает изнутри комнаты.'); return; }
  if (GUEST) { toast('Гостю стёкла не затемнить.'); return; }
  const v = Math.round(Math.max(0, Math.min(1, lv)) * 20) / 20;
  if (S.board) S.board.officeGlass = { ...glassAll(), [k]: v };
  applyGlass(); renderPlace(true);
  if (!liveRoom()) return;
  clearTimeout(glassTimer);
  glassTimer = setTimeout(() => room.api && room.api.send({ t: 'glass', key: k, level: v }), 300);
}
/** Окно пульта: насыщенность тонировки ползунком, замок; у директора — ещё окна на улицу */
function openRoomPanel(k) {
  if (S.zone !== k) { toast('Пульт работает изнутри комнаты.'); return; }
  const by = S.locks && S.locks[k];
  const pct = (v) => Math.round(v * 100);
  const slider = (key, label, hint) => `<div class="grid gap-1">
      <div class="flex items-center justify-between"><span class="font-medium">${esc(tr(label))}</span><span id="gl_${key}_v" class="text-sm tabular-nums text-gray-500">${pct(glassOf(key))}%</span></div>
      <input id="gl_${key}" type="range" min="0" max="100" step="5" value="${pct(glassOf(key))}" class="w-full accent-blue-600" aria-label="${esc(tr(label))}" />
      <p class="text-xs text-gray-500">${esc(tr(hint))}</p>
    </div>`;
  openSheet(ROOM_NAME[k] || 'Пульт', `<div class="grid gap-4">
    ${slider(k, k === 'c0' ? 'Стекло двери' : 'Стёкла в офис', k === 'c0' ? 'Затемнённую дверь снаружи не просвечивает.' : 'Сильно затемнённую комнату снаружи не видно: ни людей, ни мебели.')}
    ${k === 'c0' ? slider('street', 'Окна на улицу', 'Тонировка панорамных окон кабинета.') : ''}
    <button id="glLock" type="button" class="h-11 rounded-xl font-semibold ${by ? 'bg-red-600 text-white' : 'bg-gray-100 dark:bg-gray-800'}" ${by && by !== S.uid ? 'disabled' : ''}>${esc(tr(by ? (by === S.uid ? 'Открыть дверь' : 'Дверь закрыта') : 'Закрыть дверь изнутри'))}</button>
    <p class="text-xs text-gray-500">${esc(tr('Замок снимается кнопкой, а ещё сам — когда закрывший выходит из комнаты или из офиса.'))}</p>
  </div>`);
  for (const key of k === 'c0' ? ['c0', 'street'] : [k]) {
    const el = $(`gl_${key}`);
    el.addEventListener('input', () => { $(`gl_${key}_v`).textContent = `${el.value}%`; setGlassLevel(key, Number(el.value) / 100); });
  }
  $('glLock').addEventListener('click', () => { toggleLock(k); closeSheet(); });
}

/** Стена команды: все участники проекта, руководитель первым */
function drawTeamWall() {
  const r = S.office;
  if (!r) return;
  const b = S.board || {};
  const users = b.users || {};
  const list = membersSorted().map((uid) => {
    const u = users[uid] || {};
    return { uid, name: uid === S.uid ? (u.name || S.name || 'Вы') : (u.name || 'Участник'), photo: u.customAvatar || u.avatar || '', boss: uid === b.owner };
  });
  r.teamCount = list.length;
  r.drawTeam(list);
}

function teleport(pt) {
  S.sitting = null;
  S.pos = { x: pt.x, z: pt.z };
  S.me.position.set(pt.x, floorAt(S.level), pt.z);
  updateCut();
  if (S.office) S.office.setVisible(!!S.room);
  sendPos();
}

/** Лифт: выходим у кабины, лицом в этаж */
function liftOut(e) { return { x: e.x + 1.2, z: e.z }; }

/** Первый раз на этаже проекта: маршрут стрелками до своего кабинета (табличка светится зелёным) */
function guideToMyCabin() {
  if (TOUR.on || !tourSeen()) return; // экскурсия сама предложит дорогу в кабинет
  if (GUEST || DEMO || !S.boardId || S.invite || S.room !== S.office || S.cabGuided === S.boardId) return;
  const key = `blocko_cab_seen_${S.boardId}`;
  try { if (localStorage.getItem(key)) return; } catch (e) { return; }
  const r = S.office, i = myCab();
  if (!r || i < 0 || !r.desks[i]) return;
  S.cabGuided = S.boardId;
  try { localStorage.setItem(key, '1'); } catch (e) { /* ок */ }
  const no = r.plan.cabins[i] ? r.plan.cabins[i].no : i;
  S.invite = { pt: r.desks[i].seat, home: r.desks[i].seat, level: r.level, text: i === 0 ? tr('Ваш кабинет директора') : `${tr('Ваш кабинет')} ${no}`, until: Date.now() + 30 * 60000 };
  toast(tr('Стрелки на полу ведут в ваш кабинет. Его табличка светится зелёным.'));
}
function goOffice(quiet) {
  const r = S.office;
  if (!r) return;
  S.room = r;
  S.level = r.level;
  teleport(liftOut(r.elevator));
  S.rot = Math.PI / 2; S.me.rotation.y = S.rot; cam.yaw = S.rot + Math.PI;
  drawScreen();
  if (quiet !== true) toast(`${Office.floorLabel(r.idx)}: офис «${r.name}»`);
  stepDone('office');
  renderPlace(true);
}

function goLobby() {
  S.room = null;
  S.level = 0;
  teleport(liftOut(tower.elevator));
  S.rot = Math.PI / 2; S.me.rotation.y = S.rot; cam.yaw = S.rot + Math.PI;
  toast('Этаж 1: лобби и ресепшен');
  renderPlace(true);
}

// ---------- показ в переговорной и зале (этап 15): свой экран или камера на экран комнаты ----------
// Картинка идёт через то же соединение Cloudflare Realtime, что и голос. Смотрят те, кто в комнате.
const BSH = window.BlockoShow;
const tr = (v) => (v && window.BlockoI18n ? window.BlockoI18n.t(v) : v);
const SHOW_ROOM_NAME = { meeting: 'Переговорная', hall: 'Зал презентаций' };
S.shows = new Map(); // uid → { room, kind, sid, at } — кто что показывает
S.myShow = null; // { room, kind, stream, track, at, beat }
S.showView = {}; // room → { key, video, uid }
const showRoom = () => (BSH && S.room && S.room === S.office ? BSH.roomOfZone(S.zone) : null);
/** Стою на сцене зала у ноутбука: только отсюда в зале показывают экран и своё видео над головой */
function onStage() {
  const r = S.office;
  return !!(r && S.room === r && S.zone === 'hall' && r.plan && Office.atStage && Office.atStage(r.plan, S.pos.x - r.x, S.pos.z - r.z));
}
function allShows() {
  const m = new Map(S.shows);
  if (S.myShow) m.set(S.uid || 'me', { room: S.myShow.room, kind: S.myShow.kind, sid: 'me', at: S.myShow.at });
  return m;
}
const showWho = (uid) => (uid === (S.uid || 'me') ? 'Вы' : personName(uid));
async function startShow(kind) {
  const rk = showRoom();
  if (!rk) { toast('Показывать можно в переговорной или в зале презентаций.'); return; }
  if (rk === 'hall' && !onStage()) return; // в зале показывают только со сцены, у ноутбука
  const md = navigator.mediaDevices;
  if (!md || (kind === 'screen' ? !md.getDisplayMedia : !md.getUserMedia)) { toast(kind === 'screen' ? 'Этот браузер не умеет показывать экран. Откройте офис в Chrome, Edge или Firefox на компьютере.' : 'Этот браузер не даёт камеру.'); return; }
  if (LIVE && !voice) { toast('Показ подключится, когда вы войдёте в офис проекта.'); return; }
  let stream;
  try {
    stream = kind === 'screen' ? await md.getDisplayMedia({ video: { frameRate: 15 }, audio: false })
      : await md.getUserMedia({ video: { width: { ideal: 1280 }, height: { ideal: 720 } }, audio: false });
  } catch (e) {
    if (e && (e.name === 'NotAllowedError' || e.name === 'AbortError')) return; // передумал
    toast(kind === 'screen' ? 'Не получилось показать экран.' : 'Камера не включилась. Разрешите её в настройках сайта.');
    return;
  }
  const track = stream.getVideoTracks()[0];
  if (!track) return;
  if (S.myShow) stopShow(true);
  const at = Date.now();
  S.myShow = { room: rk, kind, stream, track, at };
  track.addEventListener('ended', () => { if (S.myShow && S.myShow.track === track) stopShow(); });
  try {
    if (LIVE) {
      // показ (экран или камера) всегда идёт дорожкой «экран»: камера-квадратик — отдельной, они не мешают друг другу
      const sid = await voice.publishTrack('screen', track);
      S.myShow.sid = sid;
      room.api && room.api.send({ t: 'show', room: S.myShow.room, kind, sid });
      S.myShow.beat = setInterval(showBeat, 60000);
      showBeat();
    }
  } catch (e) {
    toast(e && e.message ? e.message : 'Показ не начался. Попробуйте ещё раз.');
    stopShow(true);
    return;
  }
  toast(kind === 'screen' ? 'Ваш экран на экране комнаты. Остановить — кнопкой внизу.' : 'Ваша камера на экране комнаты.');
  syncShows(); renderPlace(true);
}
/** Минуты видео команды: раз в минуту, как в созвоне */
function showBeat() {
  const my = S.myShow;
  if (!my || !LIVE || !window.BlockoAPI) return;
  // напоминаем всем, что показываем: если сообщение потерялось, зрители подхватят показ
  if (my.sid && room.api && Date.now() - my.at > 30000) room.api.send({ t: 'show', room: my.room, kind: my.kind, sid: my.sid });
  const people = 1 + [...S.people.values()].filter((p) => p.live && p.mesh.visible && S.office && S.office.zoneOf(p.mesh.position.x, p.mesh.position.z) === my.room).length;
  window.BlockoAPI.call('callBeat', { scope: `b:${S.boardId}`, video: true, people, tick: true }).then((u) => {
    if (u && u.over && S.myShow === my) { toast('Минуты видео у команды закончились. Показ остановлен.'); stopShow(); }
  }).catch(() => {});
}
function stopShow(quiet) {
  const my = S.myShow;
  if (!my) return;
  S.myShow = null;
  clearInterval(my.beat);
  my.stream.getTracks().forEach((t) => t.stop());
  if (S.myFace && S.myFace.big) setBigFace(false, true);
  if (LIVE && voice) { voice.publishTrack('screen', null).catch(() => {}); room.api && room.api.send({ t: 'show', room: my.room, kind: '' }); }
  if (!quiet) toast('Показ остановлен.');
  syncShows(); renderPlace(true);
}
/** Экраны комнат: что показать на каждом; забираем чужую дорожку, только когда мы в этой комнате */
function syncShows() {
  const r = S.office;
  if (!r || !r.setShow || !BSH) return;
  const shows = allShows();
  const me = S.uid || 'me';
  for (const room of BSH.ROOMS) {
    const cur = BSH.current(shows, room);
    const v = S.showView[room] || (S.showView[room] = { key: '', video: null, uid: '' });
    // меня перебили: кто-то начал показ позже
    if (S.myShow && S.myShow.room === room && cur && cur.uid !== me) { toast(`${personName(cur.uid)} начал(а) показ — ваш показ остановлен.`); stopShow(true); return syncShows(); }
    const here = S.room === r && S.zone === room;
    let key = '';
    if (cur && cur.uid === me) key = `me:${S.myShow.at}`;
    else if (cur && here && voice) key = `${cur.uid}:${cur.sid}:${cur.kind}`;
    if (key === v.key) continue;
    // старое — убрать
    if (v.pull && voice) voice.releaseTrack(v.pull.sid, v.pull.uid, 'screen');
    v.pull = null;
    if (v.video) { v.video.srcObject = null; v.video.remove(); v.video = null; }
    v.key = key; v.uid = cur ? cur.uid : '';
    if (S.stage[room]) S.stage[room].on = false; // сцену соберём заново ниже
    if (!key) {
      if (S.fullOn && S.fullOn.which === `show:${room}`) closeFull();
      r.setShow(room, null, cur ? `${tr('Показывает')} ${personName(cur.uid)}` : '', cur ? tr('Зайдите в комнату, чтобы смотреть') : '');
      continue;
    }
    const video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.autoplay = true;
    video.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0;pointer-events:none;left:0;top:0';
    document.body.appendChild(video);
    v.video = video;
    const play = (stream) => { video.srcObject = stream; video.play().catch(() => {}); video.addEventListener('loadedmetadata', syncStage, { once: true }); syncStage(); refreshShowWin(room); };
    if (cur.uid === me) play(S.myShow.stream);
    else {
      r.setShow(room, null, `${tr('Показывает')} ${personName(cur.uid)}`, tr('Подключаю картинку…'));
      v.pull = { sid: cur.sid, uid: cur.uid, kind: cur.kind };
      const want = key;
      let got = false;
      // не пришло — пробуем снова сами, пока показ идёт и вы в комнате (раньше надо было выйти и зайти)
      const retry = () => { if (v.key === want && !got) { v.key = ''; syncShows(); } };
      voice.pullTrack(cur.sid, cur.uid, 'screen', (track) => {
        if (v.key !== want) return;
        got = true; play(new MediaStream([track]));
        // дорожка оборвалась (сбой сети у показывающего) — подключаем заново
        track.addEventListener('ended', () => { if (v.key === want) { got = false; retry(); } }, { once: true });
      })
        .then(() => setTimeout(retry, 9000))
        .catch(() => { if (v.key === want) { r.setShow(room, null, `${tr('Показывает')} ${personName(cur.uid)}`, tr('Картинка не пришла, подключаю ещё раз…')); setTimeout(retry, 3500); } });
    }
  }
  syncFaces();
  syncStage();
}
function onShowMsg(m) {
  if (m.t === 'show') {
    if (m.kind && m.sid) S.shows.set(m.id, { room: m.room, kind: m.kind, sid: m.sid, at: m.at || Date.now() });
    else S.shows.delete(m.id);
    syncShows(); renderPlace(true);
  }
  if (m.t === 'showStop' && S.myShow && S.myShow.room === m.room) { stopShow(true); toast('Руководитель остановил показ.'); }
}
/** Посмотреть показ в окне (большое или маленькое, как видео с экранов) */
function openShowWin(room) {
  const v = S.showView[room];
  if (!stageOn(room) && (!v || !v.video || !v.video.srcObject)) { toast(S.zone === room ? 'Сейчас ничего не показывают. Нажмите «Показать экран» внизу.' : 'Зайдите в комнату, чтобы смотреть показ.'); return; }
  openFull(`show:${room}`);
}
function refreshShowWin(room) {
  const f = S.fullOn;
  if (!f || f.which !== `show:${room}`) return;
  const el = f.win.querySelector('video');
  const v = S.showView[room];
  const src = stageOn(room) ? stageStream(room) : v && v.video ? v.video.srcObject : null;
  if (el && src) { el.srcObject = src; el.play().catch(() => {}); }
}
/** Переговорная и зал: «Показать экран» (или «Остановить показ»), «Сесть», «Ещё». Камера и микрофон — кнопками внизу */
function showActions(acts, set, chair) {
  const rm = showRoom();
  const cur = BSH.current(allShows(), rm);
  const me = S.uid || 'me';
  const canShare = !!(navigator.mediaDevices && navigator.mediaDevices.getDisplayMedia);
  let note = 'Все в комнате слышат и видят друг друга. Камера и микрофон — кнопками внизу. Показать презентацию — «Показать экран».';
  if (!canShare) note = 'Все в комнате слышат и видят друг друга. Камера и микрофон — кнопками внизу. Экран показывают с компьютера.';
  const stage = rm !== 'hall' || onStage();
  if (rm === 'hall' && !stage) note = 'Все в комнате слышат и видят друг друга. Камера и микрофон — кнопками внизу.';
  if (S.myShow) note = rm === 'hall' ? 'Вы показываете экран. Можно включить своё видео над головой — его увидят все в зале.' : 'Вы показываете экран. Видят все в комнате.';
  else if (cur && cur.uid !== me) note = `Показывает ${personName(cur.uid)}. Нажмите на экран комнаты — откроется крупно.${canShare && stage ? ' Ваш показ сменит этот.' : ''}`;
  set(SHOW_ROOM_NAME[rm], note);
  if (S.myShow) acts.push(act('Остановить показ', () => stopShow(), { main: true }));
  else if (canShare && stage) acts.push(act('Показать экран', () => startShow('screen'), { main: true }));
  if (S.myShow && rm === 'hall') acts.push(act(S.myFace && S.myFace.big ? 'Убрать видео над головой' : 'Видео над головой', () => setBigFace(!(S.myFace && S.myFace.big))));
  if (chair) acts.push(act('Сесть', () => sitChair(chair), { main: !acts.length }));
  const jm = !S.sitting && joinableMeet();
  if (jm && (jm.room === 'hall' ? 'hall' : 'meeting') === rm) acts.push(act('К созвону', () => joinMeet(jm.id)));
  acts.push(act('Ещё', () => openRoomMore(rm)));
}
/** Ещё: смотреть крупно, запись, проверка звука, подсказка — редкие действия не мешают главным */
function openRoomMore(rm) {
  const acts = [];
  const cur = BSH.current(allShows(), rm);
  const me = S.uid || 'me';
  if (stageOn(rm) || (cur && cur.uid !== me)) acts.push(act('Смотреть крупно', () => openShowWin(rm)));
  recActions(acts, rm);
  if (cur && cur.uid !== me && isBoss()) acts.push(act('Остановить чужой показ', () => { room.api && room.api.send({ t: 'showStop', room: rm }); }));
  acts.push(act('Проверка звука', openSoundCheck));
  acts.push(act('Как здесь всё устроено', () => openRoomHelp(rm)));
  openSheet(SHOW_ROOM_NAME[rm], `<div class="grid gap-2">${acts.map((a, i) => `<button type="button" data-more="${i}" class="h-11 rounded-xl ${i === 0 ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800'} font-semibold">${esc(tr(a.label))}</button>`).join('')}</div>`);
  $('citySheetBody').querySelectorAll('[data-more]').forEach((b) => b.addEventListener('click', () => { closeSheet(); acts[Number(b.dataset.more)].onClick(); }));
}
const showKey = () => [...allShows().entries()].map(([u, v]) => `${u}${v.room}${v.kind}${v.at}`).join(',') + recKey() + faceKey();
// ---------- переговоры: камеры участников, на экране комнаты — тот, кто говорит ----------
// Без таймера и очереди: все в комнате слышат всех, как по телефону. Камера у каждого своя (дорожка «cam»),
// на экране крупно говорящий, остальные камеры — полоской снизу; при показе экрана говорящий — окошком в углу.
S.faces = new Map(); // uid → { room, sid, at } — у кого включена камера
S.myFace = null; // { room, stream, track, at, beat }
S.faceView = new Map(); // uid → { key, video, pull, mode: 'stage'|'holo' }
S.speak = {}; // room → { uid, since, at }
S.stage = {}; // room → { canvas, ctx, on, stream }
S.holos = new Map(); // uid → { mesh, frame, tex, video } — голограмма над головой
const faceKey = () => `|f${[...S.faces.keys()].join(',')}${S.myFace ? (S.myFace.big ? 'M' : 'm') : ''}`;
const HOLO_SEE = 16; // голограмму коллеги видно с 16 м (дальше камеру не забираем — бережём минуты и сеть)
/** Где сейчас человек: этаж, комната переговоров или зал (по месту, а не по сообщению) */
function faceSpot(uid) {
  const me = S.uid || 'me';
  if (uid === me) return { x: S.pos.x, z: S.pos.z, lv: S.level > 0 ? 1 : 0, room: showRoom(), mesh: S.me };
  const p = S.people.get(uid);
  if (!p || !p.live || !p.target) return null;
  const lv = localLevel(p.target.l) > 0 ? 1 : 0;
  const z = S.office && S.room === S.office && lv ? S.office.zoneOf(p.target.x, p.target.z) : '';
  return { x: p.target.x, z: p.target.z, lv, room: BSH && z ? BSH.roomOfZone(z) : null, mesh: p.mesh };
}
/** Одна кнопка «Камера»: в переговорной и зале — квадратик на экране комнаты, в других местах — голограмма над головой */
function toggleFace() { if (S.myFace) stopFace(); else startFace(); }
/** Сказать серверу, что камера включена; big — крупное видео над головой ведущего на сцене зала */
function sendFace(f) {
  if (f && f.sid && room.api) room.api.send({ t: 'face', room: f.room, sid: f.sid, on: true, ...(f.big ? { big: true } : {}) });
}
/** Видео над головой ведущего: только у того, кто показывает экран в зале. Камера уже включена — просто переключаем вид */
async function setBigFace(on, quiet) {
  if (!on) {
    if (!S.myFace || !S.myFace.big) return;
    S.myFace.big = false; sendFace(S.myFace);
    if (!quiet) toast('Видео над головой убрано. Камера осталась включённой: вы — на экране зала.');
    syncShows(); renderPlace(true); return;
  }
  if (!S.myShow || S.myShow.room !== 'hall' || showRoom() !== 'hall') { toast('Видео над головой включает тот, кто показывает экран со сцены зала.'); return; }
  if (S.myFace) { S.myFace.big = true; sendFace(S.myFace); toast('Ваше видео над головой: его видят все в зале.'); syncShows(); renderPlace(true); return; }
  await startFace({ big: true });
}
async function startFace(opts = {}) {
  const md = navigator.mediaDevices;
  if (!md || !md.getUserMedia) { toast('Этот браузер не даёт камеру.'); return; }
  if (LIVE && !voice) { toast('Камера подключится, когда вы войдёте в офис проекта.'); return; }
  let stream;
  try { stream = await md.getUserMedia({ video: { width: { ideal: 640 }, height: { ideal: 360 }, frameRate: { ideal: 20 }, facingMode: 'user' }, audio: false }); } catch (e) {
    const why = e && (e.name === 'NotAllowedError' || e.name === 'SecurityError') ? 'denied' : e && (e.name === 'NotReadableError' || e.name === 'AbortError') ? 'busy' : 'other';
    toast(why === 'denied' ? 'Камера не включилась: разрешите её в настройках сайта.' : why === 'busy' ? 'Камера занята другой программой. Закройте её и включите снова.' : 'Камера не включилась.');
    if (why !== 'other') openSoundCheck();
    return;
  }
  const track = stream.getVideoTracks()[0];
  if (!track) return;
  if (S.myFace) stopFace(true);
  const at = Date.now();
  const rk = showRoom();
  const big = !!opts.big && rk === 'hall' && !!S.myShow && S.myShow.room === 'hall';
  S.myFace = { room: rk, stream, track, at, ...(big ? { big: true } : {}) };
  track.addEventListener('ended', () => { if (S.myFace && S.myFace.track === track) stopFace(); });
  try {
    if (LIVE) {
      const sid = await voice.publishTrack('cam', track);
      S.myFace.sid = sid;
      sendFace(S.myFace);
      S.myFace.beat = setInterval(faceBeat, 60000);
      faceBeat();
    }
  } catch (e) { toast(e && e.message ? e.message : 'Камера не подключилась. Попробуйте ещё раз.'); stopFace(true); return; }
  // камера без голоса — странно: включаем и микрофон
  const micToo = LIVE && voice && voice.mode() === 'off';
  if (micToo) voice.setMode('on');
  const where = big ? 'ваше видео над головой видят все в зале' : rk ? 'вы на экране комнаты' : 'над вами голограмма — её видят те, кто рядом';
  toast(micToo ? `Камера и микрофон включены: ${where}.` : `Камера включена: ${where}.`);
  syncShows(); renderPlace(true); paintVideoBtn();
}
function faceBeat() {
  const my = S.myFace;
  if (!my || !LIVE || !window.BlockoAPI) return;
  if (S.myShow) return; // минуты уже считает показ
  const people = 1 + [...S.faceView.values()].filter((v) => v.pull).length;
  window.BlockoAPI.call('callBeat', { scope: `b:${S.boardId}`, video: true, people, tick: true }).then((u) => {
    if (u && u.over && S.myFace === my) { toast('Минуты видео у команды закончились. Камера выключена.'); stopFace(); }
  }).catch(() => {});
}
function stopFace(quiet) {
  const my = S.myFace;
  if (!my) return;
  S.myFace = null;
  clearInterval(my.beat);
  my.stream.getTracks().forEach((t) => t.stop());
  if (LIVE && voice) { voice.publishTrack('cam', null).catch(() => {}); room.api && room.api.send({ t: 'face', room: my.room, on: false }); }
  if (!quiet) toast('Камера выключена.');
  syncShows(); renderPlace(true); paintVideoBtn();
}
function paintVideoBtn() {
  const b = $('cityVideo');
  if (!b) return;
  b.classList.toggle('is-on', !!S.myFace);
  b.title = S.myFace ? 'Камера включена: в переговорной — на экране комнаты, в других местах — голограмма над головой. Нажмите — выключить' : 'Включить камеру: в переговорной — квадратик на экране комнаты, в других местах — голограмма над головой';
  b.setAttribute('aria-label', b.title);
  b.innerHTML = `<i data-lucide="${S.myFace ? 'video' : 'video-off'}" class="w-5 h-5"></i>`;
  icons();
}
function onFaceMsg(m) {
  if (m.on && m.sid) S.faces.set(m.id, { room: m.room, sid: m.sid, at: m.at || Date.now(), ...(m.big ? { big: true } : {}) }); else S.faces.delete(m.id);
  syncShows(); renderPlace(true);
}
/** Чьи камеры забирать: в моей комнате переговоров — на экран, рядом в других местах — голограммой */
function syncFaces() {
  const me = S.uid || 'me';
  const mine = faceSpot(me);
  const here = mine ? mine.room : null;
  const want = new Map(); // uid → { key, mode }
  if (S.myFace) want.set(me, { key: `me:${S.myFace.at}`, mode: here ? (S.myFace.big && here === 'hall' ? 'big' : 'stage') : 'holo' });
  if (voice || !LIVE) {
    for (const [uid, f] of S.faces) {
      if (uid === me) continue;
      const sp = faceSpot(uid);
      if (!sp || !mine) continue;
      if (here && sp.room === here) { want.set(uid, { key: `${f.sid}:${f.at}`, mode: f.big && here === 'hall' ? 'big' : 'stage' }); continue; }
      if (sp.room && sp.room !== here) continue; // за стеклом переговорной — видно на её экране, не голограммой
      if (sp.lv !== mine.lv || here) continue; // я в переговорной — смотрю на экран комнаты
      if (Math.hypot(sp.x - mine.x, sp.z - mine.z) > HOLO_SEE) continue;
      if (!sp.mesh || !sp.mesh.visible) continue;
      want.set(uid, { key: `${f.sid}:${f.at}`, mode: 'holo' });
    }
  }
  for (const [uid, fv] of S.faceView) {
    const w = want.get(uid);
    if (w && w.key === fv.key) { fv.mode = w.mode; continue; }
    if (fv.pull && voice) voice.releaseTrack(fv.pull.sid, uid, 'cam');
    if (fv.video) { fv.video.srcObject = null; fv.video.remove(); }
    S.faceView.delete(uid);
  }
  for (const [uid, w] of want) {
    if (S.faceView.has(uid)) continue;
    const video = document.createElement('video');
    video.muted = true; video.playsInline = true; video.autoplay = true;
    video.setAttribute('playsinline', '');
    video.style.cssText = 'position:fixed;width:2px;height:2px;opacity:0;pointer-events:none;left:0;top:0';
    document.body.appendChild(video);
    const fv = { key: w.key, video, pull: null, mode: w.mode };
    S.faceView.set(uid, fv);
    const play = (stream) => { video.srcObject = stream; video.play().catch(() => {}); };
    if (uid === me) play(S.myFace.stream);
    else {
      const f = S.faces.get(uid);
      if (!voice) continue;
      fv.pull = { sid: f.sid };
      let got = false;
      const retry = () => { if (S.faceView.get(uid) === fv && !got) { if (voice) voice.releaseTrack(f.sid, uid, 'cam'); S.faceView.delete(uid); video.remove(); syncFaces(); } };
      voice.pullTrack(f.sid, uid, 'cam', (track) => { if (S.faceView.get(uid) === fv) { got = true; play(new MediaStream([track])); } })
        .then(() => setTimeout(retry, 9000)).catch(() => setTimeout(retry, 4000));
    }
  }
  syncHolos();
}
// ---------- голограмма над головой: полупрозрачное окно с камерой, как в фантастике ----------
const HOLO_W = 1.2, HOLO_H = 0.68, HOLO_Y = 3.42; // центр окна: над именем и значком статуса
const HOLO_VS = 'varying vec2 vUv; void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }';
const HOLO_FS = `uniform sampler2D map; uniform float time; uniform float ready; uniform float mirror; uniform vec4 crop; varying vec2 vUv;
void main(){
  vec2 uv = vUv; if (mirror > 0.5) uv.x = 1.0 - uv.x;
  uv = crop.xy + uv * crop.zw;
  vec3 c = ready > 0.5 ? texture2D(map, uv).rgb : vec3(0.05, 0.25, 0.32);
  vec3 tint = mix(c, c * vec3(0.72, 1.05, 1.18) + vec3(0.0, 0.04, 0.07), 0.5);
  float scan = 0.86 + 0.14 * sin(vUv.y * 220.0 - time * 7.0);
  float band = smoothstep(0.0, 0.02, abs(fract(vUv.y - time * 0.18) - 0.5) - 0.47);
  float e = min(min(vUv.x, 1.0 - vUv.x), min(vUv.y, 1.0 - vUv.y));
  float edge = 1.0 - smoothstep(0.0, 0.025, e);
  float flick = 0.95 + 0.05 * sin(time * 31.0);
  vec3 col = (tint * scan + vec3(0.15, 0.6, 0.7) * band * 0.25) * flick + vec3(0.35, 0.95, 1.0) * edge;
  gl_FragColor = vec4(col, mix(0.8, 0.95, edge));
}`;
function makeHolo(uid, video) {
  const tex = new THREE.VideoTexture(video);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.ShaderMaterial({
    uniforms: { map: { value: tex }, time: { value: 0 }, ready: { value: 0 }, mirror: { value: uid === (S.uid || 'me') ? 1 : 0 }, crop: { value: new THREE.Vector4(0, 0, 1, 1) } },
    vertexShader: HOLO_VS, fragmentShader: HOLO_FS, transparent: true, depthWrite: false, side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(HOLO_W, HOLO_H), mat);
  mesh.renderOrder = 5;
  // луч от головы к окну
  const beam = new THREE.Mesh(new THREE.ConeGeometry(HOLO_W * 0.3, HOLO_Y - HOLO_H / 2 - 2.05, 24, 1, true),
    new THREE.MeshBasicMaterial({ color: 0x5eead4, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, blending: THREE.AdditiveBlending }));
  beam.rotation.x = Math.PI; // вершина — у головы
  scene.add(mesh); scene.add(beam);
  return { mesh, beam, tex, mat, video };
}
// ---------- видео ведущего над головой на сцене зала: крупно, чисто, чуть прозрачно, без эффектов голограммы ----------
const BIG_W = 2.4, BIG_H = 1.35, BIG_Y = 3.95; // 16:9; низ окна — над именем, верх — под потолком зала
let bigMask = null, bigRim = null;
function bigCanvas(draw) {
  const c = document.createElement('canvas'); c.width = 512; c.height = Math.round(512 * BIG_H / BIG_W);
  const ctx = c.getContext('2d'); draw(ctx, c.width, c.height, Math.round(c.width * 0.035));
  const t = new THREE.CanvasTexture(c); return t;
}
function makeBigFace(uid, video) {
  // маска со скруглёнными углами и тонкая светлая рамка — общие на все окна
  if (!bigMask) bigMask = bigCanvas((ctx, w, h, r) => { ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h); ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.roundRect(1, 1, w - 2, h - 2, r); ctx.fill(); });
  if (!bigRim) { bigRim = bigCanvas((ctx, w, h, r) => { ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.roundRect(2.5, 2.5, w - 5, h - 5, r); ctx.stroke(); }); bigRim.colorSpace = THREE.SRGBColorSpace; }
  const tex = new THREE.VideoTexture(video);
  tex.colorSpace = THREE.SRGBColorSpace;
  const mat = new THREE.MeshBasicMaterial({ map: tex, alphaMap: bigMask, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide, toneMapped: false });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(BIG_W, BIG_H), mat);
  mesh.renderOrder = 5;
  const rim = new THREE.Mesh(mesh.geometry, new THREE.MeshBasicMaterial({ map: bigRim, transparent: true, opacity: 0.7, depthWrite: false, side: THREE.DoubleSide, toneMapped: false }));
  rim.renderOrder = 6; rim.position.z = 0.003; mesh.add(rim);
  scene.add(mesh);
  return { mesh, tex, mat, video, rim, big: true, mirror: uid === (S.uid || 'me') };
}
function dropHolo(uid) {
  const h = S.holos.get(uid);
  if (!h) return;
  scene.remove(h.mesh);
  h.tex.dispose(); h.mat.dispose();
  if (h.big) { h.rim.material.dispose(); h.mesh.geometry.dispose(); S.holos.delete(uid); return; }
  scene.remove(h.beam);
  h.mesh.geometry.dispose(); h.beam.geometry.dispose(); h.beam.material.dispose();
  S.holos.delete(uid);
}
function syncHolos() {
  for (const uid of [...S.holos.keys()]) {
    const fv = S.faceView.get(uid), h = S.holos.get(uid);
    if (!fv || (fv.mode !== 'holo' && fv.mode !== 'big') || h.video !== fv.video || !!h.big !== (fv.mode === 'big')) dropHolo(uid);
  }
  for (const [uid, fv] of S.faceView) {
    if (S.holos.has(uid)) continue;
    if (fv.mode === 'holo') S.holos.set(uid, makeHolo(uid, fv.video));
    else if (fv.mode === 'big') S.holos.set(uid, makeBigFace(uid, fv.video));
  }
}
function updateHolos(t) {
  if (!S.holos.size) return;
  const me = S.uid || 'me';
  for (const [uid, h] of S.holos) {
    const sp = faceSpot(uid);
    const m = sp && sp.mesh;
    const show = !!(m && m.visible); // от 1-го лица себя не видно — и своей голограммы тоже
    h.mesh.visible = show; if (h.beam) h.beam.visible = show;
    if (!show) continue;
    const base = m.position;
    if (h.big) {
      h.mesh.position.set(base.x, base.y + BIG_Y, base.z);
      h.mesh.quaternion.copy(camera.quaternion);
      const v = h.video;
      if (v.videoWidth) {
        // вписать камеру в окно 16:9 с обрезкой; свою камеру — зеркально, как в зеркале
        const va = v.videoWidth / v.videoHeight, pa = BIG_W / BIG_H;
        let ox = 0, oy = 0, sx = 1, sy = 1;
        if (va > pa) { sx = pa / va; ox = (1 - sx) / 2; } else { sy = va / pa; oy = (1 - sy) / 2; }
        if (h.mirror) { h.tex.repeat.set(-sx, sy); h.tex.offset.set(ox + sx, oy); } else { h.tex.repeat.set(sx, sy); h.tex.offset.set(ox, oy); }
      }
      continue;
    }
    h.mesh.position.set(base.x, base.y + HOLO_Y, base.z);
    h.mesh.quaternion.copy(camera.quaternion);
    const bh = h.beam.geometry.parameters.height;
    h.beam.position.set(base.x, base.y + 2.05 + bh / 2, base.z);
    const v = h.video, u = h.mat.uniforms;
    u.time.value = t;
    u.ready.value = v.videoWidth ? 1 : 0;
    if (v.videoWidth) {
      // вписать камеру в окно 16:9 с обрезкой (у телефона камера бывает вертикальной)
      const va = v.videoWidth / v.videoHeight, pa = HOLO_W / HOLO_H;
      if (va > pa) { const w = pa / va; u.crop.value.set((1 - w) / 2, 0, w, 1); } else { const hh = va / pa; u.crop.value.set(0, (1 - hh) / 2, 1, hh); }
    }
  }
}
// громкость голосов: кто говорит
let lvCtx = null;
const levelOf = new Map(); // uid → { stream, an, buf }
function levelsNow(uids) {
  const out = {};
  if (!LIVE || !voice) return out;
  try { if (!lvCtx) lvCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) { return out; }
  if (lvCtx.state === 'suspended') lvCtx.resume().catch(() => {});
  const me = S.uid || 'me';
  const streams = voice.voices();
  const mt = voice.micTrack();
  const src = new Map();
  for (const u of uids) {
    if (u === me) { if (mt) src.set(u, mt); } else if (streams.get(u)) src.set(u, streams.get(u));
  }
  for (const [u, l] of levelOf) if (!src.has(u) || (l.key !== src.get(u))) { try { l.node.disconnect(); } catch (e) { /* ок */ } levelOf.delete(u); }
  for (const [u, s] of src) {
    let l = levelOf.get(u);
    if (!l) {
      try {
        const stream = s instanceof MediaStream ? s : new MediaStream([s]);
        const node = lvCtx.createMediaStreamSource(stream);
        const an = lvCtx.createAnalyser(); an.fftSize = 512;
        node.connect(an);
        l = { key: s, node, an, buf: new Float32Array(an.fftSize) };
        levelOf.set(u, l);
      } catch (e) { continue; }
    }
    l.an.getFloatTimeDomainData(l.buf);
    let sum = 0;
    for (let i = 0; i < l.buf.length; i++) sum += l.buf[i] * l.buf[i];
    out[u] = Math.sqrt(sum / l.buf.length);
  }
  return out;
}
const peopleIn = (rm) => {
  const me = S.uid || 'me';
  const list = [...S.people.values()].filter((p) => p.live && p.mesh.visible && S.office && S.office.zoneOf(p.mesh.position.x, p.mesh.position.z) === rm).map((p) => p.uid);
  return S.zone === rm ? [me, ...list] : list;
};
/** Включить или выключить «сцену» на экране комнаты: холст с презентацией, говорящим и камерами */
function syncStage() {
  const r = S.office;
  if (!r || !r.setShow || !r.showCanvasSize || !BSH) return;
  const here = showRoom();
  for (const rm of BSH.ROOMS) {
    const v = S.showView[rm];
    const present = v && v.video && v.video.srcObject ? v.video : null;
    const faces = rm === here ? [...S.faceView.keys()].filter((u) => S.faceView.get(u).mode === 'stage') : [];
    const want = rm === here && (!!present || faces.length > 0);
    let st = S.stage[rm];
    if (want && !(st && st.on)) {
      if (!st) {
        const sz = r.showCanvasSize(rm);
        const c = document.createElement('canvas'); c.width = sz.w; c.height = sz.h;
        st = S.stage[rm] = { canvas: c, ctx: c.getContext('2d'), on: false, stream: null, room: r };
      }
      st.on = true; st.room = r;
      r.setShow(rm, st.canvas);
      drawStage(rm, Date.now());
      refreshShowWin(rm);
    } else if (!want && st && st.on) {
      st.on = false;
      const cur = BSH.current(allShows(), rm);
      r.setShow(rm, null, cur ? `${tr('Показывает')} ${showWho(cur.uid)}` : '', cur ? tr('Зайдите в комнату, чтобы смотреть') : '');
      if (S.fullOn && S.fullOn.which === `show:${rm}`) closeFull();
    }
  }
}
const stageOn = (rm) => !!(S.stage[rm] && S.stage[rm].on && S.stage[rm].room === S.office);
function stageStream(rm) {
  const st = S.stage[rm];
  if (!st) return null;
  if (!st.stream && st.canvas.captureStream) st.stream = st.canvas.captureStream(12);
  return st.stream;
}
const hueOf = (uid) => { let h = 0; for (const ch of String(uid)) h = (h * 31 + ch.charCodeAt(0)) % 360; return h; };
function drawPerson(ctx, t, uid, now) {
  const fv = S.faceView.get(uid);
  const v = fv && fv.video;
  ctx.save();
  ctx.beginPath(); ctx.rect(t.x, t.y, t.w, t.h); ctx.clip();
  ctx.fillStyle = '#0f172a'; ctx.fillRect(t.x, t.y, t.w, t.h);
  const name = tr(showWho(uid));
  if (v && v.videoWidth) {
    const f = BSH.fitRect(v.videoWidth, v.videoHeight, t, true);
    if (uid === (S.uid || 'me')) { ctx.translate(f.x * 2 + f.w, 0); ctx.scale(-1, 1); } // себя — как в зеркале
    ctx.drawImage(v, f.x, f.y, f.w, f.h);
    ctx.setTransform(1, 0, 0, 1, 0, 0);
  } else {
    // камеры нет: кружок с буквой и имя
    const r = Math.min(t.w, t.h) * 0.22;
    ctx.fillStyle = `hsl(${hueOf(uid)} 55% 45%)`;
    ctx.beginPath(); ctx.arc(t.x + t.w / 2, t.y + t.h * 0.44, r, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `700 ${Math.round(r * 0.95)}px Inter, system-ui, sans-serif`;
    ctx.fillText(String(name).trim().charAt(0).toUpperCase() || '?', t.x + t.w / 2, t.y + t.h * 0.44);
  }
  // подпись: имя, у говорящего — зелёная рамка
  const fs = Math.max(14, Math.round(Math.min(t.h * 0.075, 30)));
  ctx.font = `600 ${fs}px Inter, system-ui, sans-serif`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
  const label = t.talk ? `🎙 ${name}` : name;
  const lw = Math.min(t.w - fs, ctx.measureText(label).width + fs);
  ctx.fillStyle = 'rgba(0,0,0,0.55)';
  ctx.fillRect(t.x + fs * 0.5, t.y + t.h - fs * 2, lw, fs * 1.5);
  ctx.fillStyle = '#fff'; ctx.fillText(label, t.x + fs, t.y + t.h - fs * 1.25, lw - fs * 0.5);
  if (t.talk) { ctx.strokeStyle = '#22c55e'; ctx.lineWidth = Math.max(4, fs * 0.25); ctx.strokeRect(t.x + 2, t.y + 2, t.w - 4, t.h - 4); }
  ctx.restore();
}
function drawStage(rm, now) {
  const st = S.stage[rm];
  if (!st || !st.on) return;
  const { canvas: c, ctx } = st;
  const v = S.showView[rm];
  const present = v && v.video && v.video.srcObject ? v.video : null;
  const inRoom = peopleIn(rm);
  S.speak[rm] = BSH.pickSpeaker(levelsNow(inRoom), S.speak[rm] && inRoom.includes(S.speak[rm].uid) ? S.speak[rm] : null, now);
  const sp = S.speak[rm] ? S.speak[rm].uid : null;
  const faces = [...S.faceView.keys()].filter((u) => inRoom.includes(u) && S.faceView.get(u).mode === 'stage');
  ctx.fillStyle = '#020617'; ctx.fillRect(0, 0, c.width, c.height);
  for (const t of BSH.stageLayout({ W: c.width, H: c.height, present: !!present, speaker: sp, faces })) {
    if (t.kind === 'present') {
      if (present.videoWidth) { const f = BSH.fitRect(present.videoWidth, present.videoHeight, t, false); ctx.drawImage(present, f.x, f.y, f.w, f.h); }
    } else drawPerson(ctx, t, t.uid, now);
  }
  st.room.markShow(rm);
}
let stageAcc = 0;
function updateStages(dt) {
  stageAcc += dt;
  if (stageAcc < 0.08) return;
  stageAcc = 0;
  if (!BSH) return;
  const now = Date.now();
  for (const rm of BSH.ROOMS) if (stageOn(rm)) drawStage(rm, now);
}

// ---------- переговорная и зал: короткий инструктаж при первом входе ----------
const ROOM_HELP_KEY = 'blocko_office_room_help';
function maybeRoomHelp(rm) {
  if (!rm || S.atPc) return;
  let seen = {};
  try { seen = JSON.parse(localStorage.getItem(ROOM_HELP_KEY) || '{}') || {}; } catch (e) { seen = {}; }
  if (seen[rm]) return;
  seen[rm] = Date.now();
  try { localStorage.setItem(ROOM_HELP_KEY, JSON.stringify(seen)); } catch (e) { /* ок */ }
  openRoomHelp(rm);
}
function openRoomHelp(rm) {
  const sec = (icon, title, body) => `<section class="flex gap-3">
    <span class="flex-none w-10 h-10 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center"><i data-lucide="${icon}" class="w-5 h-5"></i></span>
    <div class="min-w-0"><h3 class="font-semibold">${title}</h3>${body}</div></section>`;
  const p = (t) => `<p class="text-sm text-gray-600 dark:text-gray-300 mt-0.5">${t}</p>`;
  const ol = (items) => `<ol class="text-sm text-gray-600 dark:text-gray-300 mt-1 grid gap-1 list-decimal pl-5">${items.map((x) => `<li>${x}</li>`).join('')}</ol>`;
  openSheet(rm === 'hall' ? 'Зал презентаций: как здесь работать' : 'Переговорная: как здесь работать', `<div class="grid gap-4">
    ${sec('phone', 'Разговор', p('В комнате все слышат всех, из любого угла. Микрофон — кнопка внизу, или держите V, пока говорите. Снаружи через стекло вас почти не слышно.'))}
    ${sec('video', 'Камера', p('Кнопка камеры внизу. Камеры всех, кто в комнате, — квадратиками на экране комнаты; кто говорит — в зелёной рамке. Включили камеру — микрофон включится сам.'))}
    ${sec('monitor-up', 'Показ экрана или презентации', p('«Показать экран» — выберите окно с презентацией или весь экран. Картинка крупно, камеры — столбиком справа. Показать может любой: ваш показ сменит прежний.'))}
    ${sec('circle-dot', 'Запись', p('«Ещё» → «Записать». У всех вверху появится плашка «Идёт запись». «Не согласен» — ваш голос не попадёт в запись. Отменить запись у всех может только директор.'))}
    ${sec('audio-lines', 'Кого-то не слышно?', p('«Ещё» → «Проверка звука»: там видно, кто кого слышит, и что поправить в настройках телефона или компьютера.'))}
    <p class="text-xs text-gray-500">Открыть эту подсказку снова — «Ещё» → «Как здесь всё устроено».</p>
    <button type="button" id="roomHelpOk" class="h-11 rounded-xl bg-blue-600 text-white font-semibold">Понятно</button>
  </div>`);
  icons();
  $('roomHelpOk').addEventListener('click', closeSheet);
}


// ---------- запись планёрки: пишет тот, кто включил; все в комнате видят плашку «Идёт запись» ----------
// «Не согласен» — голос этого человека не попадает в запись (его по-прежнему слышно). Руководитель останавливает у всех.
S.recs = new Map(); // uid → { room, at } — кто пишет
S.recNo = new Map(); // uid → { room, at } — кто не согласен
S.myRec = null; // { room, at, ctx, dest, rec, chunks, nodes, timer }
const recKey = () => `|r${[...S.recs.keys()].join(',')}|n${[...S.recNo.keys()].join(',')}|m${S.myRec ? 1 : 0}`;
function onRecMsg(m) {
  if (m.t === 'rec') {
    const was = S.recs.has(m.id);
    if (m.on) S.recs.set(m.id, { room: m.room, at: m.at }); else S.recs.delete(m.id);
    if (m.on && !was && m.id !== S.uid && S.zone === m.room) toast(`${personName(m.id)} включил(а) запись. Не согласны — нажмите на плашку вверху.`);
  }
  if (m.t === 'recNo') { if (m.on) S.recNo.set(m.id, { room: m.room, at: m.at }); else S.recNo.delete(m.id); }
  if (m.t === 'recStop') {
    for (const [u, v] of [...S.recs]) if (v.room === m.room) S.recs.delete(u);
    if (S.myRec && S.myRec.room === m.room) { stopRec(); toast('Руководитель остановил запись. Файл сохранён.'); }
    else if (S.zone === m.room) toast('Руководитель остановил запись.');
  }
  paintRec(); renderPlace(true);
}
async function startRec() {
  const rm = showRoom();
  if (!rm) { toast('Записывать можно в переговорной или в зале презентаций.'); return; }
  if (GUEST) { toast('Запись включают сотрудники офиса.'); return; }
  if (DEMO) { toast('В демо записи нет. В своём проекте запись голосов сохранится файлом и придёт в чат проекта.'); return; }
  if (!voice || !window.MediaRecorder || !window.AudioContext) { toast('Этот браузер не умеет записывать. Откройте офис в Chrome или Edge.'); return; }
  const ctx = new AudioContext();
  ctx.resume().catch(() => {});
  const dest = ctx.createMediaStreamDestination();
  const type = ['audio/webm;codecs=opus', 'audio/webm', 'audio/mp4'].find((t) => MediaRecorder.isTypeSupported(t)) || '';
  let rec;
  try { rec = new MediaRecorder(dest.stream, { ...(type ? { mimeType: type } : {}), audioBitsPerSecond: 48000 }); } catch (e) { toast('Запись не началась.'); ctx.close(); return; }
  const my = { room: rm, at: Date.now(), ctx, dest, rec, chunks: [], nodes: new Map(), type: rec.mimeType || type || 'audio/webm' };
  rec.ondataavailable = (e) => { if (e.data && e.data.size) my.chunks.push(e.data); };
  rec.onstop = () => saveRec(my);
  rec.start(5000);
  S.myRec = my;
  my.timer = setInterval(recMix, 700);
  recMix();
  room.api && room.api.send({ t: 'rec', room: rm, on: true });
  toast('Запись идёт. Все в комнате видят плашку вверху.');
  paintRec(); renderPlace(true);
}
/** Кого слышно в записи: голоса с той же громкостью, что у меня в ушах, без тех, кто не согласен, и мой микрофон */
function recMix() {
  const my = S.myRec;
  if (!my || !voice) return;
  const gains = voiceGains();
  const heard = voice.voices();
  const ok = new Set(BSH.recordable([...heard.keys()], S.recNo, my.room));
  const want = new Map();
  for (const [uid, stream] of heard) if (ok.has(uid)) want.set(uid, { stream, gain: Math.min(1, gains.get(uid) || 0) });
  const mic = voice.micTrack();
  if (mic) want.set('me', { stream: new MediaStream([mic]), gain: 1, track: mic });
  for (const [uid, n] of my.nodes) {
    const w = want.get(uid);
    if (!w || w.stream !== n.stream && !(w.track && n.track === w.track)) { try { n.src.disconnect(); n.g.disconnect(); } catch (e) { /* ок */ } my.nodes.delete(uid); }
  }
  for (const [uid, w] of want) {
    let n = my.nodes.get(uid);
    if (!n) {
      try {
        const src = my.ctx.createMediaStreamSource(w.stream);
        const g = my.ctx.createGain();
        src.connect(g); g.connect(my.dest);
        n = { src, g, stream: w.stream, track: w.track || null };
        my.nodes.set(uid, n);
      } catch (e) { continue; }
    }
    n.g.gain.value = w.gain;
  }
}
function stopRec() {
  const my = S.myRec;
  if (!my) return;
  S.myRec = null;
  clearInterval(my.timer);
  try { my.rec.stop(); } catch (e) { saveRec(my); }
  room.api && room.api.send({ t: 'rec', room: my.room, on: false });
  paintRec(); renderPlace(true);
}
/** Файл записи: скачивается у того, кто писал, и (если хранилище проекта позволяет) уходит в чат проекта */
async function saveRec(my) {
  try { my.ctx.close(); } catch (e) { /* ок */ }
  if (!my.chunks.length) return;
  const ext = /mp4/.test(my.type) ? 'm4a' : 'webm';
  const name = BSH.fileName(`${tr(SHOW_ROOM_NAME[my.room])} · ${tr('запись')}`, my.at, ext);
  const blob = new Blob(my.chunks, { type: my.type.split(';')[0] });
  const file = new File([blob], name, { type: blob.type });
  const a = document.createElement('a');
  a.href = URL.createObjectURL(blob); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
  const mins = Math.max(1, Math.round((Date.now() - my.at) / 60000));
  try {
    const stored = file.size <= 25 * 1024 * 1024 && window.BlockoBilling ? await window.BlockoBilling.uploadFile(file, { kind: 'chat-file', boardId: S.boardId }) : null;
    if (stored && stored.url) {
      await postChat(`🎙 ${tr('Запись')}: ${tr(SHOW_ROOM_NAME[my.room])}, ${mins} ${tr('мин')}`, { attachment: { type: 'file', url: stored.url, name, size: `${(file.size / 1024).toFixed(1)} KB` } });
      toast('Запись сохранена у вас и отправлена в чат проекта.');
      return;
    }
  } catch (e) { /* ниже */ }
  toast('Запись сохранена файлом у вас на устройстве.');
}
async function postChat(text, extra = {}) {
  if (DEMO || !S.boardId) return;
  const u = ((S.board && S.board.users) || {})[S.uid] || {};
  await db.collection('boards').doc(S.boardId).collection('chat').doc().set({
    text,
    user: { id: S.uid, name: u.name || S.name || 'Участник', avatar: u.avatar || null, customAvatar: u.customAvatar || null, badgeStatus: u.badgeStatus || null, badgeConfig: u.badgeConfig || null },
    likes: [], clientTs: Date.now(), ...extra,
    timestamp: firebase.firestore.FieldValue.serverTimestamp(),
  });
}
const iRefuse = (rm) => !!(S.recNo.get(S.uid) && S.recNo.get(S.uid).room === rm);
function setRefuse(rm, on) { room.api && room.api.send({ t: 'recNo', room: rm, on }); toast(on ? 'Ваш голос не попадёт в запись. Вас по-прежнему слышно.' : 'Ваш голос снова пишется.'); }
function recActions(acts, rm) {
  const who = BSH.recorders(S.recs, rm).filter((u) => u !== S.uid);
  if (S.myRec) acts.push(act('Остановить запись', stopRec));
  else if (!GUEST) acts.push(act('Записать', startRec));
  if (who.length) acts.push(act(iRefuse(rm) ? 'Согласен на запись' : 'Не согласен на запись', () => setRefuse(rm, !iRefuse(rm))));
  if (isBoss() && (who.length || S.myRec)) acts.push(act('Остановить запись у всех', () => { room.api && room.api.send({ t: 'recStop', room: rm }); }));
}
/** Плашка вверху: «Идёт запись: Аня» — нажатие показывает, кто пишет, и что можно сделать */
function paintRec() {
  let el = $('cityRec');
  const rm = S.room === S.office ? BSH.roomOfZone(S.zone) : null;
  const ids = rm ? BSH.recorders(S.recs, rm) : [];
  if (S.myRec && rm === S.myRec.room && !ids.includes(S.uid)) ids.push(S.uid);
  if (!ids.length) { if (el) el.remove(); return; }
  if (!el) {
    el = document.createElement('button');
    el.id = 'cityRec'; el.type = 'button'; el.className = 'city-rec';
    el.addEventListener('click', openRecInfo);
    document.body.appendChild(el);
  }
  const label = BSH.recLabel(ids.map((u) => (u === S.uid ? tr('вы') : personName(u))));
  el.innerHTML = `<span class="city-rec-dot"></span><span>${esc(label)}</span>${iRefuse(rm) ? `<span class="city-rec-no">${esc(tr('ваш голос не пишется'))}</span>` : ''}`;
}
function openRecInfo() {
  const rm = BSH.roomOfZone(S.zone);
  if (!rm) return;
  const ids = BSH.recorders(S.recs, rm);
  const no = BSH.recorders(S.recNo, rm);
  const li = (u) => `<li class="flex items-center gap-2 py-1.5"><span class="w-2 h-2 rounded-full bg-red-500"></span>${esc(u === S.uid ? 'Вы' : personName(u))}</li>`;
  openSheet('Идёт запись', `<p class="text-sm text-gray-500 mb-2">Записывают голоса в комнате «${esc(tr(SHOW_ROOM_NAME[rm]))}»:</p>
    <ul class="mb-3">${ids.map(li).join('')}</ul>
    ${no.length ? `<p class="text-sm text-gray-500 mb-3">Не согласны, их голос не пишется: ${esc(no.map((u) => (u === S.uid ? 'вы' : personName(u))).join(', '))}</p>` : ''}
    <div class="grid gap-2">
      ${ids.some((u) => u !== S.uid) ? `<button id="recNoBtn" type="button" class="city-act ${iRefuse(rm) ? '' : 'is-main'}"><span>${iRefuse(rm) ? 'Согласен: пишите мой голос' : 'Не согласен: не записывать мой голос'}</span></button>` : ''}
      ${S.myRec ? '<button id="recMine" type="button" class="city-act"><span>Остановить мою запись</span></button>' : ''}
      ${isBoss() ? '<button id="recAll" type="button" class="city-act"><span>Остановить запись у всех</span></button>' : ''}
    </div>
    <p class="mt-3 text-xs text-gray-500">Запретить запись может только руководитель проекта. Не хотите участвовать — напишите ему или выйдите из комнаты.</p>`);
  const b1 = $('recNoBtn'); if (b1) b1.addEventListener('click', () => { setRefuse(rm, !iRefuse(rm)); closeSheet(); });
  const b2 = $('recMine'); if (b2) b2.addEventListener('click', () => { stopRec(); closeSheet(); });
  const b3 = $('recAll'); if (b3) b3.addEventListener('click', () => { room.api && room.api.send({ t: 'recStop', room: rm }); closeSheet(); });
}

// ---------- игры чилл-зоны (этап 7): окно игры — city/games-ui.js, правила и ИИ — city/games-logic.js ----------
let gamesUi = null;
function games() {
  if (gamesUi || !window.BlockoGamesUI || !window.BlockoGames) return gamesUi;
  gamesUi = window.BlockoGamesUI.create({
    get uid() { return S.uid; },
    myName: () => S.name || 'Коллега',
    boardId: () => S.boardId,
    db: () => (DEMO || typeof db === 'undefined' ? null : db),
    demo: DEMO,
    toast,
    isBoss,
    nameOf: (uid) => (uid === S.uid ? 'Вы' : (S.people.get(uid) || {}).name || ''),
    gamesOff: () => !!(S.board && S.board.gamesOff),
    refreshOff: () => (DEMO ? Promise.resolve() : db.collection('boards').doc(S.boardId).get().then((d) => { if (d.exists && S.board) S.board.gamesOff = !!d.data().gamesOff; }).catch(() => {})),
    setGamesOff: (off) => db.collection('boards').doc(S.boardId).update({ gamesOff: off }).then(() => { if (S.board) S.board.gamesOff = off; toast(off ? 'Игры в офисе выключены для команды.' : 'Игры в офисе снова включены.'); }),
    sitAt: (table, side) => sitGame(table, side),
    standUp: () => standUp(),
    onPlaying: (on) => gameBreak(on),
    onTables: () => { S.gamesVer = (S.gamesVer || 0) + 1; renderPlace(); },
    onCast: (c) => castGame(c),
  });
  return gamesUi;
}
/** Сесть на пуф у игрового столика: своя сторона, занято — не садимся */
function sitGame(table, side) {
  const r = S.office;
  if (!r || !S.room) { toast('Поднимитесь в офис, чтобы сесть за игровой столик.'); return false; }
  const k = r.chairs.findIndex((c) => c.game === table && c.side === side);
  if (k < 0) return false;
  if (S.sitting !== r.chairs[k] && takenChairs().has(k)) { toast('Это место занято.'); return false; }
  seatOn(k);
  return true;
}
function gameActions(c, acts, set) {
  const info = gamesUi.tableInfo(c.game);
  set(`Игровой столик ${c.game + 1}`, info.text);
  const open = (side) => () => { if (sitGame(c.game, side)) gamesUi.openTable(c.game); };
  if (info.kind === 'join') {
    // соперник уже сидит на одном пуфе — садимся на другой
    const taken = takenChairs();
    const side = [1, 0].find((sd) => !S.office.chairs.some((x, k) => x.game === c.game && x.side === sd && taken.has(k)));
    const sd = side === undefined ? 1 : side;
    acts.push(act('Играть вдвоём', open(sd), { main: true }));
    // или с ИИ: ожидающий узнаёт и тоже может сыграть с ИИ
    acts.push(act('Играть с ИИ', () => {
      if (!sitGame(c.game, sd)) return;
      gamesUi.playAi(c.game, info.gkind);
      if (room.api && info.a) room.api.send({ t: 'gameNo', to: info.a, table: c.game });
    }));
  }
  else if (info.kind === 'watch') acts.push(act('Смотреть партию', () => gamesUi.openTable(c.game), { main: true }));
  else if (info.kind === 'wait' || info.kind === 'mine-net') acts.push(act('Вернуться к партии', open(info.side || 0), { main: true }));
  else acts.push(act('Сесть и выбрать игру', open(c.side || 0), { main: true }));
}
/** «Позвать играть»: садимся за свободный столик, коллега получает приглашение */
function inviteToPlay(uid) {
  const r = S.office;
  if (!r) return;
  const tables = [...new Set(r.chairs.filter((c) => c.game != null).map((c) => c.game))];
  const taken = takenChairs();
  const free = tables.find((t) => gamesUi.tableInfo(t).kind === 'free' && !r.chairs.some((c, k) => c.game === t && taken.has(k)));
  if (free === undefined) { toast('Все игровые столики сейчас заняты.'); return; }
  if (!sitGame(free, 0)) return;
  gamesUi.inviteMenu(uid, free);
}
/**
 * Статус по месту: в чилл-зоне — «В чилл-зоне» (перерыв в учёте времени), в переговорной и зале — «В переговорной»,
 * «В зале презентаций». Ставится сам, только если у вас нет своего статуса, и сам снимается, когда вы ушли.
 * Место должно продержаться 4 секунды — проходя мимо, статус не мигает.
 */
const ZONE_STATUS = {
  chill: { kind: 'break', emoji: '🎲', text: 'В чилл-зоне' },
  meeting: { kind: 'custom', emoji: '🤝', text: 'В переговорной' },
  hall: { kind: 'custom', emoji: '🎤', text: 'В зале презентаций' },
};
const isZoneStatus = (m) => !!m && Object.values(ZONE_STATUS).some((z) => z.kind === m.kind && z.text === m.text && !m.until);
let zoneSt = { zone: '', since: 0, busy: false };
function gameBreak() { zoneStatus(Date.now()); }
function zoneStatus(now) {
  if (!BS || DEMO || GUEST || !S.uid) return;
  const z = S.room === S.office && ZONE_STATUS[S.zone] ? S.zone : '';
  if (z !== zoneSt.zone) { zoneSt.zone = z; zoneSt.since = now; }
  if (zoneSt.busy || now - zoneSt.since < 4000) return;
  const m = BS.mine();
  const want = z ? ZONE_STATUS[z] : null;
  let job = null;
  if (want && (!m || isZoneStatus(m)) && !(m && m.text === want.text)) job = BS.set({ ...want });
  else if (!want && isZoneStatus(m)) job = BS.clear();
  if (!job) return;
  zoneSt.busy = true;
  Promise.resolve(job).catch(() => {}).then(() => { zoneSt.busy = false; });
}

const ZONE_NAME = { meeting: 'Переговорная', hall: 'Зал презентаций', chill: 'Чилл-зона', cabinet: 'Кабинет руководителя', screen: 'Кресло у большого экрана', coffee: 'Кофе-точка' };

/** Кресла, где кто-то сидит: коллеги в офисе сейчас (сидя) и те, кто отдыхает в чилл-зоне */
function takenChairs() {
  const r = S.office;
  if (!r) return new Set();
  const pts = [];
  for (const p of S.people.values()) {
    if (!p.mesh.visible && !(p.live && p.target && p.target.m === 'sit')) continue;
    const sittingLive = p.live && p.target && p.target.m === 'sit';
    const resting = !p.live && p.status === 'desk' && !(S.seating.has(p.uid));
    if (sittingLive || resting) pts.push({ x: p.mesh.position.x, z: p.mesh.position.z });
  }
  return Office.chairsTaken(r.chairs, pts);
}

/** Сесть в кресло: занято — на ближайшее свободное в той же комнате (потом — на любое ближайшее) */
function sitChair(c) {
  const r = S.office;
  if (!r) return;
  const k = Office.pickChair(r.chairs, c.i, takenChairs(), { cab: myCab() });
  if (k < 0) { toast(c.zone === 'cabinet' ? 'В кабинете руководителя сидит только он.' : 'Свободных мест рядом нет.'); return; }
  seatOn(k);
  if (k !== c.i) toast('Это место занято, вы сели рядом.');
}
function seatOn(k) {
  const r = S.office;
  const ch = r.chairs[k];
  S.sitting = ch;
  S.pos = { x: ch.x, z: ch.z };
  S.rot = ch.rot; S.me.rotation.y = ch.rot;
  S.me.position.set(ch.x, r.y, ch.z);
  updateCut();
  sendPos();
  setTimeout(sendPos, 300); // сервер пропускает частые сообщения: второе точно дойдёт
  renderPlace(true);
  if (ch.kind === 'pouf' && !S.poufHint) { S.poufHint = true; toast('Пуф круглый: стрелками ← → можно повернуться.'); }
}
function standUp() {
  if (gamesUi && gamesUi.isOpen()) gamesUi.close();
  if (!S.sitting) return;
  S.sitting = null;
  renderPlace(true);
}

/** Сесть в кресло за столом, не открывая компьютер: сидишь, смотришь, говоришь */
function sitDesk(d) {
  const sp = sitSpot(d);
  const face = d.face != null ? d.face : Math.PI;
  S.sitting = { x: sp.x, z: sp.z, rot: face, kind: 'desk', desk: d };
  S.pos = { x: sp.x, z: sp.z };
  S.rot = face; S.me.rotation.y = face;
  S.me.position.set(sp.x, d.y, sp.z);
  updateCut();
  sendPos();
  setTimeout(sendPos, 300);
  renderPlace(true);
}
function sitAt(d) {
  S.sitting = null;
  S.myDesk = { desk: d };
  stepDone('desk');
  teleport(d.seat);
  const sp = sitSpot(d);
  S.me.position.set(sp.x, d.y, sp.z);
  const face = d.face != null ? d.face : Math.PI;
  S.rot = face; S.me.rotation.y = face; cam.yaw = face + Math.PI;
  openPc();
}

/** Большой экран крупно: картинка того же холста, что висит на стене */
function openScreen() {
  const r = S.room;
  if (!r) return;
  const sc = screenCfg();
  if (sc.mode === 'video' && sc.video) {
    openSheet('Экран: видео', `<div class="aspect-video w-full rounded-xl overflow-hidden bg-black"><iframe class="w-full h-full" src="${esc(Dr().ytEmbed(sc.video, sc.videos).replace('controls=0', 'controls=1'))}" title="Видео на большом экране" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe></div>
      <p class="mt-3 text-xs text-gray-500">Видео крутится на большом экране по кругу без звука. Здесь можно включить звук.</p>`);
    return;
  }
  if (sc.mode === 'banner' && sc.image) {
    openSheet('Экран: баннер', `<img alt="Баннер на большом экране" class="w-full rounded-xl border border-gray-200 dark:border-gray-800" src="${esc(sc.image)}" />`);
    return;
  }
  const tab = S.tabs[S.screenTab];
  openSheet(`Экран: ${tab ? tab.name : 'Главная'}`, `<img alt="Доска вкладки на большом экране" class="w-full rounded-xl border border-gray-200 dark:border-gray-800" src="${r.slides.hall.canvas.toDataURL('image/png')}" />
    <p class="mt-3 text-xs text-gray-500">Экран обновляется сам, пока вы в офисе. Менять задачи можно за компьютером на любом свободном столе.</p>`);
}

function showTab(i) {
  S.screenTab = i;
  drawScreen();
  renderPlace(true);
}

// ---------- большой экран: доска, баннер или видео YouTube (настройка в документе доски: officeScreen) ----------
const Dr = () => window.BlockoCityDrawers;
const NO_SCREEN = { mode: 'board', image: '', video: '', videos: [], stats: [] };
// большой экран у входа: слайды доска → баннер → видео (как плазма, без показателей)
const screenCfg = () => { const v = Dr() ? Dr().normPlasma(S.board && S.board.officeScreen) : NO_SCREEN; return v.mode === 'stats' ? { ...v, mode: 'board' } : v; };
// плазма в кабинете руководителя: своя настройка в документе доски (bossScreen), меняет только руководитель
const SCREEN_FIELD = { hall: 'officeScreen', boss: 'bossScreen', chill: 'chillScreen' };
const plasmaCfg = () => (Dr() ? Dr().normPlasma(S.board && S.board.bossScreen) : NO_SCREEN);
// релакс-экран в чилл-зоне: только видео; пока никто не выбрал своё — горящий камин
const relaxCfg = () => ({ mode: 'video', image: '', video: (Dr() && Dr().relaxVideo(S.board && S.board.chillScreen)) || '' });
// Звук релакс-видео. Для всех (настройка проекта): 'all' — звук видео вместо музыки, иначе — музыка.
// Лично у себя (в этом браузере): 'video' — слышу видео только я, 'mute' — у себя без звука видео.
const CHILL_KEY = 'blocko_chill_sound';
S.chillMine = (() => { try { const v = localStorage.getItem(CHILL_KEY); return v === 'video' || v === 'mute' ? v : ''; } catch (e) { return ''; } })();
const chillShared = () => (S.board && S.board.chillScreen && S.board.chillScreen.sound === 'all' ? 'all' : 'music');
const chillVideoSound = () => S.chillMine === 'video' || (S.chillMine !== 'mute' && chillShared() === 'all');
function setChillMine(v) {
  S.chillMine = v === 'video' || v === 'mute' ? v : '';
  try { if (S.chillMine) localStorage.setItem(CHILL_KEY, S.chillMine); else localStorage.removeItem(CHILL_KEY); } catch (e) { /* ок */ }
  renderPlace(true);
}
const cfgOf = (which) => (which === 'boss' ? plasmaCfg() : which === 'chill' ? relaxCfg() : screenCfg());
/** В демо баннер с устройства живёт только в памяти (data:-ссылку база не примет) */
const demoImg = (which) => (DEMO && S.demoBanners && S.demoBanners[which]) || '';
const canSetPlasma = () => DEMO || (!!S.uid && !!S.board && S.board.owner === S.uid);
const canSetScreen = () => {
  if (DEMO) return true;
  const b = S.board || {};
  return !!S.uid && (b.owner === S.uid || ((b.users || {})[S.uid] || {}).role === 'editor');
};
/** Экран в мире молчит, пока он сам открыт в окне или окно большое */
const fullHides = (which) => !!(S.fullOn && (S.fullOn.big || S.fullOn.which === which));
/** Ссылка на ролики экрана: плейлист по кругу, с управлением из страницы (пауза, когда ушли) */
const slideEmbed = (c) => `${Dr().ytEmbed(c.video, c.videos)}&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
/**
 * Видео на экране со слайдами: рядом — играет; ушли недалеко (по этажу) — пауза, вернулись — продолжает с того же места;
 * ушли с этажа или слайд другой — плеер закрывается.
 */
function slideVideo(P, which, mesh, near, px, size) {
  const r = S.office;
  const c = cfgOf(which);
  const has = !!(r && mesh && c.mode === 'video' && c.video && S.room === r);
  const on = has && near && !S.atPc && !S.editing && !document.hidden && !fullHides(which);
  if (on) { P.show(mesh, slideEmbed(c), px, size); P.render(camera); }
  else if (has && P.on) P.park();
  else if (!has && (P.on || P.parked)) P.hide();
  const sl = r && r.slides && r.slides[which];
  const key = which === 'boss' ? 'plasmaHole' : 'holeOn';
  if (sl && r[key] !== on) { r[key] = on; sl.hole(on); }
}
function updateScreenVideo() {
  const r = S.office;
  // большой экран у входа: играет, пока герой в общем пространстве рядом
  slideVideo(VIDEO, 'hall', r && r.screenMesh, !!(r && S.zone === 'open' && Math.hypot(S.pos.x - r.screenSpot.x, S.pos.z - r.screenSpot.z) < 20), r && r.screenPx, r && r.screenSize);
  // плазма: видео играет, пока герой в кабинете руководителя
  slideVideo(PLASMA, 'boss', r && r.plasmaMesh, S.zone === 'c0', r && r.plasmaPx, r && r.plasmaSize);
  // релакс-экран: играет, пока герой в чилл-зоне
  const rc = relaxCfg();
  // в чилл-зоне костёр горит с любого места зоны; на подходе (за 12 м) ролик уже грузится, чтобы горел, когда вы войдёте
  const rBase = !!(r && r.relaxMesh && rc.video && S.room === r && r.chillAt && !S.atPc && !S.editing && !document.hidden && !fullHides('chill'));
  const rNear = rBase && r.chillAt(S.pos.x, S.pos.z) > 0;
  const rSoon = rBase && !rNear && r.chillAt(S.pos.x, S.pos.z, 12) > 0;
  // на экране партия: видео на паузе и спрятано, вернулись к видео — играет дальше
  const rVideo = chillSlideNow().id === 'video';
  const rOn = rNear && rVideo;
  const rSound = rOn && chillVideoSound();
  S.relaxSound = rSound;
  // ссылка одна и та же (без звука), звук включается командой плееру — иначе ролик грузился бы заново
  const rUrl = rc.video ? Dr().ytEmbed(rc.video) + `&enablejsapi=1&origin=${encodeURIComponent(location.origin)}` : '';
  if (rOn) {
    RELAX.show(r.relaxMesh, rUrl, r.relaxPx, r.relaxSize); RELAX.render(camera);
    // громкость — по тому, насколько вы в чилл-зоне: у края тише, как и музыка
    if (rSound) {
      const vol = Math.round(100 * Math.min(1, r.chillAt(S.pos.x, S.pos.z)));
      const t = performance.now();
      if (vol !== S.relaxVol || t - (S.relaxVolAt || 0) > 3000) { S.relaxVol = vol; S.relaxVolAt = t; RELAX.post('unMute'); RELAX.post('setVolume', [vol]); }
    } else if (S.relaxVol !== -1) { S.relaxVol = -1; RELAX.post('mute'); }
  } else if (rSoon && rVideo) {
    if (S.relaxVol !== -1) { S.relaxVol = -1; RELAX.post('mute'); }
    RELAX.preload(r.relaxMesh, rUrl, r.relaxPx, r.relaxSize);
  } else if (RELAX.on && (rNear || rSoon)) RELAX.park();
  else if (!rNear && !rSoon && (RELAX.on || RELAX.parked || RELAX.loading)) { RELAX.hide(); S.relaxVol = -1; }
  if (r && r.slides && r.relaxHole !== rOn) { r.relaxHole = rOn; r.slides.chill.hole(rOn); }
}
async function saveScreen(cfg, which = 'hall') {
  const v = Dr().normPlasma(cfg);
  if (which === 'hall' && v.mode === 'stats') v.mode = 'board';
  if (!S.board) return;
  const field = SCREEN_FIELD[which];
  S.board[field] = v;
  drawScreen(); renderPlace(true);
  if (DEMO || !S.boardId) return;
  try {
    await db.collection('boards').doc(S.boardId).update({ [field]: v, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
  } catch (e) { toast('Не получилось сохранить настройку экрана. Проверьте права в проекте.'); }
}
// ---------- экран чилл-зоны: релакс-видео и партии за игровыми столиками ----------
// Кто играет, рассылает комнате, что на доске (без ходов и кораблей); у каждого зрителя свой слайд: видео или партия.
// Стрелки появляются, только когда кто-то играет. Партия без новостей 45 секунд — пропадает.
S.casts = new Map();
S.chillSlide = 'video';
const CAST_FRESH = 45000, CAST_BEAT = 15000;
const GAME_TITLE = { chess: 'Шахматы', checkers: 'Шашки', battleship: 'Морской бой', connect4: 'Четыре в ряд', reversi: 'Реверси' };
/** Своя партия изменилась (null — встали из-за столика): рассказать комнате, не чаще 3 раз в секунду */
function castGame(c) {
  S.myCast = c;
  if (c) S.casts.set(S.uid || 'me', { cast: c, at: Date.now() });
  else S.casts.delete(S.uid || 'me');
  drawChill();
  if (DEMO || GUEST) return;
  clearTimeout(S.castTimer);
  const go = () => { S.castAt = Date.now(); castSend({ t: 'gameCast', cast: S.myCast || { off: true } }); };
  const wait = 350 - (Date.now() - (S.castAt || 0));
  if (wait > 0 && c) S.castTimer = setTimeout(go, wait); else go();
}
setInterval(() => {
  // своя партия идёт — напоминаем комнате (кто пришёл позже, тоже увидит); чужие старые — убираем
  if (S.myCast && !DEMO && !GUEST && Date.now() - (S.castAt || 0) > CAST_BEAT) { S.castAt = Date.now(); castSend({ t: 'gameCast', cast: S.myCast }); }
  if (S.myCast) S.casts.set(S.uid || 'me', { cast: S.myCast, at: Date.now() });
  const old = [...S.casts.entries()].filter(([, v]) => Date.now() - v.at > CAST_FRESH).map(([k]) => k);
  if (old.length) { old.forEach((k) => S.casts.delete(k)); drawChill(); }
}, 5000);
const castSend = (msg) => { if (room.api && S.live) room.api.send(msg); };
function gotCast(from, c) {
  if (!from || from === S.uid) return;
  if (!c || c.off) S.casts.delete(from); else S.casts.set(from, { cast: c, at: Date.now() });
  drawChill();
}
/** Слайды экрана чилл-зоны: видео и по одной партии на столик (вдвоём оба игрока шлют одно и то же) */
function chillSlides() {
  const by = new Map();
  for (const v of S.casts.values()) {
    if (Date.now() - v.at > CAST_FRESH) continue;
    const t = v.cast.table, cur = by.get(t);
    if (!cur || v.at > cur.at) by.set(t, v);
  }
  return [{ id: 'video' }, ...[...by.entries()].sort((a, b) => a[0] - b[0]).map(([t, v]) => ({ id: `t${t}`, cast: v.cast }))];
}
function chillSlideNow() {
  const list = chillSlides();
  return list.find((x) => x.id === S.chillSlide) || list[0];
}
function stepChill(dir) {
  const list = chillSlides();
  if (list.length < 2) { toast('Сейчас никто не играет. Когда сядут за игровой столик, партию можно будет смотреть здесь.'); S.chillSlide = 'video'; drawChill(); return; }
  const i = Math.max(0, list.findIndex((x) => x.id === chillSlideNow().id));
  S.chillSlide = list[(i + (dir < 0 ? list.length - 1 : 1)) % list.length].id;
  drawChill(); renderPlace(true);
}
function drawChill() {
  const r = S.office;
  if (!r || !r.slides || !r.slides.chill) return;
  const list = chillSlides(), cur = chillSlideNow(), index = list.indexOf(cur);
  if (cur.id !== S.chillSlide) S.chillSlide = cur.id;
  if (cur.id === 'video') {
    r.slides.chill.set({ mode: 'video', videos: [relaxCfg().video].filter(Boolean), can: list.length > 1, caption: 'Релакс-видео', index, count: list.length });
    return;
  }
  const c = cur.cast, nm = c.names || {};
  r.slides.chill.set({ mode: 'game', game: c, can: true, caption: `${tr(GAME_TITLE[c.kind] || 'Игра')}: ${nm[1] || ''} — ${nm[2] || tr('ждём соперника')}`, index, count: list.length });
}
/** Нажали на экран чилл-зоны: на видео — выбрать ролик и звук; на партии — смотреть её крупно (если она общая) */
function chillTap() {
  const cur = chillSlideNow();
  if (cur.id === 'video') { openRelaxSetup(); return; }
  const c = cur.cast;
  if (!c.ai && games() && !DEMO) { gamesUi.openTable(c.table); return; }
  toast(c.ai ? 'Партия с ИИ: следите за ней на экране.' : 'Партия идёт за игровым столиком.');
}

// ---------- слайды на плазме и большом экране: переключение, задача крупно, баннер с кадрированием, ролики, показатели ----------
const SLIDE_TITLE = { board: 'Доска проекта', banner: 'Баннер', video: 'Видео', stats: 'Показатели' };
const canSlides = (which) => (which === 'boss' ? canSetPlasma() : canSetScreen());
/** Соседний слайд (стрелки на панели под экраном; у чилл-зоны — по бокам). Меняет руководитель; у большого экрана — и редакторы */
function stepSlide(which, dir) {
  if (which === 'chill') { stepChill(dir); return; }
  if (!canSlides(which)) { toast(which === 'boss' ? 'Слайды на плазме переключает руководитель.' : 'Слайды на экране переключают руководитель и редакторы.'); return; }
  const c = cfgOf(which);
  let mode = Dr().plasmaStep(c.mode, dir);
  if (which === 'hall' && mode === 'stats') mode = Dr().plasmaStep(mode, dir);
  saveScreen({ ...c, mode }, which);
}
/** Нажали на экран: задача — крупно; руководителю (редактору) — сменить картинку, ролики, показатели; остальным — во весь экран */
function slideTap(which, uv) {
  if (which === 'chill') { chillTap(); return; }
  const r = S.office;
  const c = cfgOf(which), can = canSlides(which);
  if (c.mode === 'board') {
    const id = r && r.slides ? r.slides[which].cardAt(uv) : '';
    if (id) openCardView(id); else openFull(which);
    return;
  }
  if (can && c.mode === 'banner') { pickBanner(which); return; }
  if (can && c.mode === 'video') { openVideoSetup(which); return; }
  if (can && c.mode === 'stats') { openStatsSetup(); return; }
  if ((c.mode === 'banner' && !c.image && !demoImg(which)) || (c.mode === 'video' && !c.video)) { toast(which === 'boss' ? 'Руководитель ещё не выбрал, что здесь показать.' : 'Руководитель или редактор ещё не выбрал, что здесь показать.'); return; }
  openFull(which);
}
/** Кнопки слайда в меню у экрана */
function slideActs(which, c, acts) {
  if (!canSlides(which)) return;
  acts.push(act('Следующий слайд', () => stepSlide(which, 1)));
  if (c.mode === 'banner') acts.push(act(c.image ? 'Сменить картинку' : 'Выбрать картинку', () => pickBanner(which)));
  if (c.mode === 'video') acts.push(act('Ссылки на видео', () => openVideoSetup(which)));
  if (c.mode === 'stats') acts.push(act('Какие показатели', openStatsSetup));
}

/** Задача с экрана — крупно, только просмотр: менять её можно за компьютером */
function openCardView(id) {
  const c = (S.cards || []).find((x) => String(x.id) === String(id));
  if (!c) return;
  const users = (S.board && S.board.users) || {};
  const col = ((S.board && S.board.columns) || []).find((x) => String(x.id) === String(c.columnId));
  const tags = (Array.isArray(c.tags) ? c.tags : []).map(String);
  const who = tags.filter((t) => /^tag_user_/.test(t)).map((t) => (users[t.slice(9)] || {}).name).filter(Boolean);
  const tagName = new Map(((S.board && S.board.tags) || []).filter((t) => t && t.id).map((t) => [String(t.id), t]));
  const topics = tags.filter((t) => !/^tag_user_/.test(t) && tagName.get(t)).map((t) => tagName.get(t));
  const due = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(c.dueDate || ''));
  // описание бывает HTML из редактора доски: показываем только текст
  const descText = (() => { const d = document.createElement('div'); d.innerHTML = String(c.description || '').replace(/<(br|\/p|\/div|\/li)>/gi, '\n$&'); return (d.textContent || '').replace(/\n{3,}/g, '\n\n').trim(); })();
  const list = Array.isArray(c.checklist) ? c.checklist.filter((i) => i && i.text) : [];
  const comments = Array.isArray(c.comments) ? c.comments.filter((x) => x && x.text).slice(-5) : [];
  const chip = (t, cls) => `<span class="inline-flex items-center gap-1 h-7 px-2.5 rounded-full text-xs font-medium ${cls}">${t}</span>`;
  openSheet(c.title || tr('Без названия'), `<div class="grid gap-3">
    <div class="flex flex-wrap gap-1.5">
      ${col ? chip(`<i data-lucide="columns-3" class="w-3.5 h-3.5"></i>${esc(col.name || '')}`, 'bg-blue-50 text-blue-700 dark:bg-blue-950/50 dark:text-blue-300') : ''}
      ${due ? chip(`<i data-lucide="calendar" class="w-3.5 h-3.5"></i>${due[3]}.${due[2]}.${due[1]}`, 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300') : ''}
      ${who.map((n) => chip(`<i data-lucide="user-round" class="w-3.5 h-3.5"></i>${esc(n)}`, 'bg-amber-50 text-amber-800 dark:bg-amber-950/40 dark:text-amber-300')).join('')}
      ${topics.map((t) => chip(esc(t.name || ''), 'bg-gray-100 text-gray-700 dark:bg-gray-800 dark:text-gray-300')).join('')}
    </div>
    ${descText ? `<div class="whitespace-pre-line text-sm leading-relaxed text-gray-700 dark:text-gray-200 max-h-[40vh] overflow-auto">${esc(descText)}</div>` : `<p class="text-sm text-gray-500">${tr('Описания нет.')}</p>`}
    ${list.length ? `<div><div class="text-xs font-semibold text-gray-500 mb-1">${tr('Чек-лист')} · ${list.filter((i) => i.isCompleted).length}/${list.length}</div><ul class="grid gap-1">${list.slice(0, 20).map((i) => `<li class="flex items-start gap-2 text-sm"><i data-lucide="${i.isCompleted ? 'check-square' : 'square'}" class="w-4 h-4 mt-0.5 shrink-0 ${i.isCompleted ? 'text-green-600' : 'text-gray-400'}"></i><span class="${i.isCompleted ? 'line-through text-gray-400' : ''}">${esc(i.text)}</span></li>`).join('')}</ul></div>` : ''}
    ${comments.length ? `<div><div class="text-xs font-semibold text-gray-500 mb-1">${tr('Комментарии')}</div><div class="grid gap-1.5">${comments.map((x) => `<div class="text-sm rounded-lg bg-gray-50 dark:bg-gray-800/60 p-2"><span class="font-semibold">${esc((x.user && x.user.name) || '')}</span> ${esc(x.text)}</div>`).join('')}</div></div>` : ''}
    <p class="text-xs text-gray-500">${tr('Только просмотр. Изменить задачу можно за компьютером на любом свободном столе.')}</p>
  </div>`);
}

/** Баннер: сразу выбор файла, потом кадр под размер экрана (перетащить, приблизить) — и на экран */
function pickBanner(which) {
  const inp = document.createElement('input');
  inp.type = 'file'; inp.accept = 'image/*';
  inp.addEventListener('change', () => { const f = inp.files && inp.files[0]; if (f) openCrop(which, f); });
  inp.click();
}
const SLIDE_PX = { boss: { w: 1920, h: 1080 }, hall: { w: 2400, h: 960 } };
function openCrop(which, file) {
  if (file.size > 40 * 1024 * 1024) { toast('Картинка больше 40 МБ.'); return; }
  const out = SLIDE_PX[which] || SLIDE_PX.boss;
  const url = URL.createObjectURL(file);
  const img = new Image();
  img.onerror = () => { URL.revokeObjectURL(url); toast('Этот файл не открывается как картинка. Подойдут PNG, JPG, WebP, GIF.'); };
  img.onload = () => {
    openSheet(which === 'boss' ? 'Баннер на плазме' : 'Баннер на большом экране', `<div class="grid gap-3">
      <div id="cropBox" class="relative w-full overflow-hidden rounded-xl bg-black touch-none select-none cursor-grab" style="aspect-ratio:${out.w}/${out.h}">
        <img id="cropImg" alt="" draggable="false" src="${url}" style="position:absolute;left:0;top:0;max-width:none;transform-origin:0 0;pointer-events:none" />
      </div>
      <label class="flex items-center gap-3 text-sm"><i data-lucide="zoom-out" class="w-4 h-4 text-gray-500"></i><input id="cropZoom" type="range" min="1" max="4" step="0.01" value="1" class="grow accent-blue-600" /><i data-lucide="zoom-in" class="w-4 h-4 text-gray-500"></i></label>
      <p class="text-xs text-gray-500">${tr('Перетащите картинку, чтобы выбрать кадр. Ползунок или колесо мыши — приблизить.')}</p>
      <p id="cropErr" class="hidden text-sm text-red-600"></p>
      <button id="cropSave" type="button" class="h-11 rounded-xl bg-blue-600 text-white font-semibold">${tr('Поставить на экран')}</button>
    </div>`);
    const box = $('cropBox'), im = $('cropImg'), zoom = $('cropZoom');
    const iw = img.naturalWidth, ih = img.naturalHeight;
    let z = 1, ox = 0, oy = 0;
    const dims = () => { const bw = box.clientWidth, bh = box.clientHeight; return { bw, bh, s: Math.max(bw / iw, bh / ih) * z }; };
    const clamp = () => { const { bw, bh, s } = dims(); ox = Math.min(0, Math.max(bw - iw * s, ox)); oy = Math.min(0, Math.max(bh - ih * s, oy)); };
    const paint = () => { clamp(); const { s } = dims(); im.style.width = `${iw}px`; im.style.height = `${ih}px`; im.style.transform = `translate(${ox}px,${oy}px) scale(${s})`; };
    { const { bw, bh, s } = dims(); ox = (bw - iw * s) / 2; oy = (bh - ih * s) / 2; }
    paint();
    const setZoom = (nz, cx, cy) => {
      const { bw, bh, s } = dims();
      const px = cx == null ? bw / 2 : cx, py = cy == null ? bh / 2 : cy;
      const ix = (px - ox) / s, iy = (py - oy) / s;
      z = Math.max(1, Math.min(4, nz));
      const s2 = dims().s;
      ox = px - ix * s2; oy = py - iy * s2;
      zoom.value = String(z);
      paint();
    };
    zoom.addEventListener('input', () => setZoom(Number(zoom.value)));
    box.addEventListener('wheel', (e) => { e.preventDefault(); const rc = box.getBoundingClientRect(); setZoom(z * (e.deltaY < 0 ? 1.1 : 1 / 1.1), e.clientX - rc.left, e.clientY - rc.top); }, { passive: false });
    box.addEventListener('pointerdown', (e) => {
      e.preventDefault();
      box.setPointerCapture(e.pointerId);
      box.classList.add('cursor-grabbing');
      const st = { x: e.clientX, y: e.clientY, ox, oy };
      const move = (ev) => { ox = st.ox + ev.clientX - st.x; oy = st.oy + ev.clientY - st.y; paint(); };
      const up = () => { box.removeEventListener('pointermove', move); box.removeEventListener('pointerup', up); box.removeEventListener('pointercancel', up); box.classList.remove('cursor-grabbing'); };
      box.addEventListener('pointermove', move); box.addEventListener('pointerup', up); box.addEventListener('pointercancel', up);
    });
    $('cropSave').addEventListener('click', async () => {
      const btn = $('cropSave'), err = $('cropErr');
      const { bw, bh, s } = dims();
      const cv = document.createElement('canvas'); cv.width = out.w; cv.height = out.h;
      const cx = cv.getContext('2d');
      cx.fillStyle = '#000'; cx.fillRect(0, 0, out.w, out.h);
      cx.imageSmoothingQuality = 'high';
      cx.drawImage(img, -ox / s, -oy / s, bw / s, bh / s, 0, 0, out.w, out.h);
      URL.revokeObjectURL(url);
      btn.disabled = true; btn.textContent = tr('Загружаем…');
      const c = cfgOf(which);
      try {
        if (DEMO || !window.BlockoBilling) {
          S.demoBanners = { ...(S.demoBanners || {}), [which]: cv.toDataURL('image/jpeg', 0.9) };
          S.board[SCREEN_FIELD[which]] = { ...c, mode: 'banner', image: 'https://demo.blocko.cloud/banner' };
          drawScreen(); renderPlace(true);
        } else {
          const blob = await new Promise((ok) => cv.toBlob(ok, 'image/jpeg', 0.9));
          if (!blob) throw new Error(tr('Не получилось подготовить картинку.'));
          const res = await window.BlockoBilling.uploadImage(new File([blob], 'banner.jpg', { type: 'image/jpeg' }), { kind: 'background', boardId: S.boardId });
          await saveScreen({ ...c, mode: 'banner', image: res.url }, which);
        }
        closeSheet();
        toast(which === 'boss' ? 'Баннер на плазме.' : 'Баннер на экране.');
      } catch (e) {
        btn.disabled = false; btn.textContent = tr('Поставить на экран');
        err.textContent = e && e.message ? e.message : tr('Не получилось загрузить картинку.'); err.classList.remove('hidden');
      }
    });
  };
  img.src = url;
}

/** Ролики YouTube: одна или несколько ссылок, играют по очереди и по кругу */
function openVideoSetup(which) {
  const c = cfgOf(which);
  const row = (v) => `<div class="flex gap-2" data-vrow><input type="url" inputmode="url" placeholder="${tr('Ссылка на ролик YouTube')}" value="${v ? `https://youtu.be/${esc(v)}` : ''}" class="grow h-10 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 text-sm" />
    <button type="button" data-vdel class="h-10 w-10 shrink-0 grid place-items-center rounded-lg border border-gray-200 dark:border-gray-700 text-gray-500 hover:text-red-600" title="${tr('Убрать')}" aria-label="${tr('Убрать')}"><i data-lucide="x" class="w-4 h-4"></i></button></div>`;
  openSheet(which === 'boss' ? 'Видео на плазме' : 'Видео на большом экране', `<form id="vidForm" class="grid gap-2">
    <div id="vidRows" class="grid gap-2">${(c.videos.length ? c.videos : ['']).map(row).join('')}</div>
    <button id="vidAdd" type="button" class="inline-flex items-center gap-2 h-10 px-3 rounded-lg border border-dashed border-gray-300 dark:border-gray-600 text-sm font-medium w-fit"><i data-lucide="plus" class="w-4 h-4"></i>${tr('Добавить ещё ссылку')}</button>
    <p class="text-xs text-gray-500">${tr('Ролики играют без звука по очереди и по кругу. Со звуком и кнопкой «следующий» — во весь экран.')}</p>
    <p id="vidErr" class="hidden text-sm text-red-600"></p>
    <div class="flex gap-2 mt-1"><button type="submit" class="flex-1 h-11 rounded-xl bg-blue-600 text-white font-semibold">${tr('Показать на экране')}</button>
      ${c.video ? `<button id="vidFull" type="button" class="h-11 px-4 rounded-xl bg-gray-100 dark:bg-gray-800 font-semibold">${tr('Во весь экран')}</button>` : ''}</div>
  </form>`);
  const rows = $('vidRows');
  const bindDel = () => rows.querySelectorAll('[data-vdel]').forEach((b) => { b.onclick = () => { if (rows.children.length > 1) b.closest('[data-vrow]').remove(); else b.closest('[data-vrow]').querySelector('input').value = ''; }; });
  bindDel();
  $('vidAdd').addEventListener('click', () => {
    if (rows.children.length >= Dr().VIDEOS_MAX) { toast(`${tr('Не больше')} ${Dr().VIDEOS_MAX} ${tr('роликов')}.`); return; }
    rows.insertAdjacentHTML('beforeend', row('')); icons(); bindDel();
    rows.lastElementChild.querySelector('input').focus();
  });
  if ($('vidFull')) $('vidFull').addEventListener('click', () => { closeSheet(); openFull(which); });
  $('vidForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const vals = [...rows.querySelectorAll('input')].map((i) => i.value.trim()).filter(Boolean);
    const ids = vals.map((v) => Dr().ytId(v));
    const err = $('vidErr');
    if (ids.some((x) => !x)) { err.textContent = tr('Не похоже на ссылку YouTube. Скопируйте адрес ролика из браузера.'); err.classList.remove('hidden'); return; }
    if (!ids.length) { err.textContent = tr('Добавьте хотя бы одну ссылку.'); err.classList.remove('hidden'); return; }
    await saveScreen({ ...cfgOf(which), mode: 'video', videos: ids, video: ids[0] }, which);
    closeSheet();
    toast(ids.length > 1 ? 'Ролики на экране: играют по очереди и по кругу.' : 'Видео на экране.');
  });
}

/** Показатели на плазме: руководитель выбирает, какие видны всем в кабинете */
const STAT_PICK = [
  ['doing', 'В работе', 'Задачи в колонках вроде «В работе»'],
  ['doneWeek', 'Выполнено за 7 дней', 'Карточки, попавшие в «Готово» за неделю'],
  ['overdue', 'Просрочено', 'Срок прошёл, а задача не в «Готово»'],
  ['open', 'Открытых задач', 'Всё, что ещё не в «Готово»'],
  ['people', 'Специалистов в работе', 'У кого сейчас есть задачи в работе'],
  ['team', 'Команда', 'По людям: в работе, сделано за неделю и доля в срок'],
  ['plan', 'План недели', 'Пункты, которые вы пишете сами'],
];
function openStatsSetup() {
  const c = plasmaCfg();
  openSheet('Показатели на плазме', `<form id="stForm" class="grid gap-2">
    ${STAT_PICK.map(([k, t, n]) => `<label class="flex items-start gap-3 rounded-xl border border-gray-200 dark:border-gray-700 p-3 cursor-pointer has-[:checked]:border-blue-500 has-[:checked]:bg-blue-50 dark:has-[:checked]:bg-blue-950/40">
      <input type="checkbox" value="${k}" class="mt-1 accent-blue-600" ${c.stats.includes(k) ? 'checked' : ''} />
      <span class="min-w-0"><span class="block font-semibold">${tr(t)}</span><span class="block text-xs text-gray-500">${tr(n)}</span></span></label>`).join('')}
    <div class="flex gap-2 mt-2"><button type="submit" class="flex-1 h-11 rounded-xl bg-blue-600 text-white font-semibold">${tr('Сохранить')}</button>
      <button id="stPlan" type="button" class="h-11 px-4 rounded-xl bg-gray-100 dark:bg-gray-800 font-semibold">${tr('План недели')}</button></div>
  </form>`);
  $('stPlan').addEventListener('click', openPlanSetup);
  $('stForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const stats = [...$('stForm').querySelectorAll('input:checked')].map((i) => i.value);
    await saveScreen({ ...plasmaCfg(), mode: 'stats', stats }, 'boss');
    closeSheet(); toast('Показатели на плазме.');
  });
}

function drawScreen() {
  const r = S.office, tab = S.tabs[S.screenTab];
  if (!r || !tab || S.room !== r || !r.slides) return;
  drawPlasma();
  drawChill();
  refreshFull();
  drawBoss();
  const sc = screenCfg();
  r.slides.hall.set({ ...sc, image: demoImg('hall') || sc.image, can: canSetScreen(), columns: tabColumns(tab.id), cards: S.cards, users: (S.board && S.board.users) || {}, tab: S.tabs.length > 1 ? tab.name : '' });
}
const tabColumns = (id) => ((S.board && S.board.columns) || []).filter((c) => String(c.spaceId || 'default') === id);
/** Плазма руководителя: доска — всегда главная вкладка проекта */
function drawPlasma() {
  const r = S.office;
  if (!r || !r.slides || !S.board) return;
  const pc = plasmaCfg();
  const main = S.tabs[0];
  r.slides.boss.set({ ...pc, image: demoImg('boss') || pc.image, can: canSetPlasma(), columns: tabColumns(main ? main.id : 'default'), cards: S.cards, users: S.board.users || {},
    face: pc.mode === 'stats' && BW() ? BW().faces({ board: S.board, cards: S.cards }) : null });
}

// ---------- кабинет руководителя: логотип за спиной (показатели — слайд плазмы) ----------
const BW = () => window.BlockoBossWall;
// часы на фасаде: у каждого своё время, в своём формате (12 или 24 часа)
const CLOCK_H12 = (() => { try { return !!new Intl.DateTimeFormat(undefined, { hour: 'numeric' }).resolvedOptions().hour12; } catch (e) { return false; } })();
function updateClock(t) {
  const bw = BW();
  if (!bw || !bw.clockFace) return;
  const now = Date.now();
  // новогодний двор: каждый год сам с 20 декабря по 15 января, руководитель может выключить
  const ny = NY_PREVIEW || (!!bw.newYearOn && bw.newYearOn(S.board, now));
  if (world.newYear) { world.newYear.setOn(ny); world.newYear.update(S.night || 0, t); }
  if (S.office && S.office.setNewYear) { S.office.setNewYear(ny); S.office.newYearTick(S.night || 0, t); }
  if (!tower.setClock || (tower.group && !tower.group.visible)) return;
  tower.setClock(bw.clockFace(S.board, now, CLOCK_H12), S.night || 0, ny ? bw.newYearNumber(now) : null);
}
function drawBoss() {
  const r = S.office;
  if (!r || !r.drawLogo || !BW() || !S.board) return;
  r.drawLogo(BW().logoFace(S.board));
}
function openPlanSetup() {
  const cur = BW() ? BW().normPlan(S.board && S.board.weekPlan) : { text: '' };
  openSheet('План недели', `<form id="wpForm" class="grid gap-2">
    <textarea id="wpText" rows="7" maxlength="${BW() ? BW().PLAN_MAX : 600}" placeholder="Каждый пункт с новой строки" class="w-full rounded-xl border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 p-3 text-sm">${esc(cur.text)}</textarea>
    <p class="text-xs text-gray-500">Виден на плазме в вашем кабинете, на слайде «Показатели».</p>
    <button type="submit" class="mt-1 h-11 rounded-xl bg-blue-600 text-white font-semibold">Сохранить</button>
  </form>`);
  $('wpForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const text = $('wpText').value.trim().slice(0, BW() ? BW().PLAN_MAX : 600);
    const me = (((S.board && S.board.users) || {})[S.uid] || {}).name || '';
    S.board.weekPlan = { text, by: me, at: Date.now() };
    drawPlasma(); closeSheet(); toast('План недели на плазме.');
    if (DEMO || !S.boardId) return;
    try { await db.collection('boards').doc(S.boardId).update({ weekPlan: { text, by: me, at: firebase.firestore.FieldValue.serverTimestamp() }, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }); }
    catch (e) { toast('Не получилось сохранить план. Проверьте интернет.'); }
  });
}
/** Логотип за спиной руководителя: картинка для кабинета, логотип проекта с главной или знак с буквами проекта */
function logoFormHtml() {
  const face = BW().logoFace(S.board);
  const own = !!(S.board && BW().logoFace({ bossLogo: S.board.bossLogo }).img);
  const proj = !!BW().logoFace({ look: S.board && S.board.look }).img;
  const now = own ? `За спиной руководителя — логотип и название проекта «${esc(face.name)}». Сейчас — своя картинка для кабинета.`
    : proj ? `За спиной руководителя — логотип и название проекта «${esc(face.name)}». Сейчас — логотип проекта с главной.`
      : `За спиной руководителя — логотип и название проекта «${esc(face.name)}». Сейчас — знак с буквами «${esc(face.mark)}».`;
  return `<form id="lgForm" class="grid gap-3">
    <p class="text-sm text-gray-600 dark:text-gray-300">${now}</p>
    <div class="flex items-center gap-3">
      ${face.img ? `<img src="${esc(face.img)}" alt="" class="w-14 h-14 rounded-xl object-contain bg-white border border-gray-200 dark:border-gray-700" referrerpolicy="no-referrer" onerror="this.remove()">` : `<span class="w-14 h-14 rounded-xl bg-blue-900 text-amber-100 font-extrabold text-lg flex items-center justify-center">${esc(face.mark)}</span>`}
      <label class="inline-flex items-center gap-2 h-10 px-3 rounded-lg border border-gray-200 dark:border-gray-700 text-sm font-medium cursor-pointer hover:bg-gray-50 dark:hover:bg-gray-800 w-fit"><i data-lucide="upload" class="w-4 h-4"></i><span id="lgName">${face.img ? 'Заменить логотип' : 'Загрузить логотип'}</span><input id="lgFile" type="file" accept="image/png,image/jpeg,image/webp,image/svg+xml" class="sr-only" /></label>
    </div>
    <p class="text-xs text-gray-500">Лучше квадратная картинка PNG с прозрачным фоном.</p>
    <p id="lgErr" class="hidden text-sm text-red-600"></p>
    <div class="flex gap-2"><button id="lgSave" type="submit" class="flex-1 h-11 rounded-xl bg-blue-600 text-white font-semibold">Сохранить</button>${own ? `<button id="lgReset" type="button" class="h-11 px-4 rounded-xl bg-gray-100 dark:bg-gray-800 font-semibold">${proj ? 'Логотип проекта' : 'Знак с буквами'}</button>` : ''}</div>
  </form>`;
}
/** Кнопки формы логотипа; done — что сделать после сохранения (закрыть окно или перерисовать блок в профиле) */
function bindLogoForm(done) {
  const save = async (url) => {
    S.board.bossLogo = url; drawBoss(); done(true);
    if (DEMO || !S.boardId) return;
    try { await db.collection('boards').doc(S.boardId).update({ bossLogo: url, updatedAt: firebase.firestore.FieldValue.serverTimestamp() }); }
    catch (e) { toast('Не получилось сохранить логотип.'); }
  };
  $('lgFile').addEventListener('change', () => { const f = $('lgFile').files[0]; if (f) $('lgName').textContent = f.name.slice(0, 40); });
  if ($('lgReset')) $('lgReset').addEventListener('click', () => save(''));
  $('lgForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const f = $('lgFile').files[0], err = $('lgErr');
    if (!f) { done(false); return; }
    if (f.size > 8 * 1024 * 1024) { err.textContent = 'Картинка больше 8 МБ.'; err.classList.remove('hidden'); return; }
    const btn = $('lgSave'); btn.disabled = true; btn.textContent = 'Загружаем…';
    try {
      if (DEMO || !window.BlockoBilling) { done(false); toast('В демо логотип не сохраняется.'); return; }
      await save((await window.BlockoBilling.uploadImage(f, { kind: 'background', boardId: S.boardId })).url);
    } catch (e) { btn.disabled = false; btn.textContent = 'Сохранить'; err.textContent = e && e.message ? e.message : 'Не получилось загрузить картинку.'; err.classList.remove('hidden'); }
  });
}
// ---------- книга на столике у дивана директора: своя ссылка (сайт, приложение) ----------
/** Нажали на книгу: открыть ссылку (в окне офиса или в новой вкладке); ссылки нет — руководитель её задаёт */
function openBook() {
  const bk = BW() ? BW().bookLink(S.board) : { url: '' };
  if (!bk.url) {
    if (canSetPlasma() && !GUEST) { openSheet('Книга на столике', bookFormHtml(true)); bindBookForm((saved) => { closeSheet(); if (saved) openBook(); }); }
    else toast('Руководитель ещё не выбрал, что открывает эта книга.');
    return;
  }
  if (bk.frame) openBookWindow(bk);
  else window.open(bk.url, '_blank', 'noopener');
}
/** Окно поверх офиса: сайт во фрейме; если сайт не разрешает показывать себя внутри — кнопка «Открыть в новой вкладке» */
function openBookWindow(bk) {
  let w = $('bookWin');
  if (!w) {
    w = document.createElement('div');
    w.id = 'bookWin';
    w.style.cssText = 'position:fixed;inset:0;z-index:1200;display:flex;align-items:center;justify-content:center;padding:14px;background:rgba(3,7,18,.55);backdrop-filter:blur(8px)';
    document.body.appendChild(w);
    w.addEventListener('click', (e) => { if (e.target === w) closeBook(); });
  }
  w.innerHTML = `<div class="relative w-full h-full max-w-[1200px] flex flex-col rounded-3xl overflow-hidden bg-white dark:bg-gray-900 shadow-2xl">
    <div class="flex items-center gap-2 px-4 h-14 border-b border-gray-200 dark:border-gray-800">
      <i data-lucide="book-open" class="w-5 h-5 text-amber-700"></i>
      <span class="flex-1 min-w-0 truncate font-semibold">${esc(bk.title || bk.url)}</span>
      <a href="${esc(bk.url)}" target="_blank" rel="noopener noreferrer" class="h-9 px-3 rounded-lg bg-gray-100 dark:bg-gray-800 text-sm font-medium flex items-center gap-1.5"><i data-lucide="external-link" class="w-4 h-4"></i><span>${esc(tr('Открыть в новой вкладке'))}</span></a>
      <button id="bookX" type="button" class="h-9 w-9 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 flex items-center justify-center" aria-label="${esc(tr('Закрыть'))}"><i data-lucide="x" class="w-5 h-5"></i></button>
    </div>
    <iframe src="${esc(bk.url)}" title="${esc(bk.title || '')}" class="flex-1 w-full border-0 bg-white" referrerpolicy="no-referrer" sandbox="allow-scripts allow-same-origin allow-popups allow-forms"></iframe>
    <p class="px-4 py-2 text-xs text-gray-500 border-t border-gray-200 dark:border-gray-800">${esc(tr('Пусто? Этот сайт не разрешает показывать себя внутри других сайтов — откройте его в новой вкладке.'))}</p>
  </div>`;
  w.hidden = false;
  icons();
  $('bookX').addEventListener('click', closeBook);
  S.bookOpen = true;
}
// окно убираем целиком: у него свой display:flex, и атрибут hidden его не прятал — оставался затемнённый фон
function closeBook() { const w = $('bookWin'); if (w) w.remove(); S.bookOpen = false; }
document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && S.bookOpen) closeBook(); });
/** Форма ссылки книги (в окне при первом нажатии и в профиле «Мой герой») */
function bookFormHtml(first = false) {
  const bk = BW().bookLink(S.board);
  return `<form id="bkForm" class="grid gap-2">
    ${first ? `<p class="text-sm text-gray-600 dark:text-gray-300">${esc(tr('Выберите, что будет открывать эта книга: любой сайт или веб-приложение, например Библию онлайн. Потом поменять можно в «Мой герой» › «Профиль».'))}</p>` : ''}
    <input id="bkUrl" type="url" inputmode="url" maxlength="600" placeholder="https://…" value="${esc(bk.url)}" class="w-full h-10 rounded-xl bg-gray-100 dark:bg-gray-800 px-3 outline-none focus:ring-4 focus:ring-blue-500/20" />
    <input id="bkTitle" maxlength="40" placeholder="${esc(tr('Подпись, например «Библия»'))}" value="${esc(String(((S.board && S.board.bossBook) || {}).title || ''))}" class="w-full h-10 rounded-xl bg-gray-100 dark:bg-gray-800 px-3 outline-none focus:ring-4 focus:ring-blue-500/20" />
    <label class="flex items-start gap-2 text-sm"><input id="bkFrame" type="checkbox" class="mt-1 w-4 h-4" ${bk.frame ? 'checked' : ''} /><span>${esc(tr('Открывать в окне офиса (если сайт не разрешает — откроется кнопкой в новой вкладке)'))}</span></label>
    <p id="bkErr" class="hidden text-sm text-red-600"></p>
    <div class="flex gap-2"><button type="submit" class="flex-1 h-10 rounded-xl bg-blue-600 text-white font-semibold">${esc(tr('Сохранить'))}</button>${bk.url ? `<button id="bkOff" type="button" class="h-10 px-3 rounded-xl bg-gray-100 dark:bg-gray-800 font-semibold">${esc(tr('Убрать ссылку'))}</button>` : ''}</div>
  </form>`;
}
function bindBookForm(done) {
  const save = async (v) => {
    S.board.bossBook = v;
    done(true);
    if (DEMO || !S.boardId) return;
    try { await db.collection('boards').doc(S.boardId).update({ bossBook: v || firebase.firestore.FieldValue.delete(), updatedAt: firebase.firestore.FieldValue.serverTimestamp() }); }
    catch (e) { toast('Не получилось сохранить ссылку.'); }
  };
  if ($('bkOff')) $('bkOff').addEventListener('click', () => save(null));
  $('bkForm').addEventListener('submit', (ev) => {
    ev.preventDefault();
    let url = $('bkUrl').value.trim();
    if (url && !/^[a-z]+:/i.test(url)) url = `https://${url}`; // ввели «bible.com» — достроим
    const err = $('bkErr');
    if (!/^https:\/\/[^\s"'<>]{4,600}$/.test(url)) { err.textContent = tr('Нужна ссылка, которая начинается с https://'); err.classList.remove('hidden'); return; }
    save({ url, title: $('bkTitle').value.replace(/\s+/g, ' ').trim().slice(0, 40), frame: $('bkFrame').checked });
  });
}

function openLogoSetup() {
  openSheet('Логотип в кабинете', logoFormHtml());
  bindLogoForm(() => closeSheet());
}

// ---------- во весь экран: большой экран или плазма. Видео — со звуком и кнопками YouTube ----------
// ---------- экран «во весь экран»: большое окно поверх затемнённого офиса или маленькое окно поверх офиса ----------
// Большое окно — как окна аналитики и планера на доске: офис вокруг затемнён и не двигается.
// Потянули за угол и уменьшили — затемнение уходит, можно ходить, а видео играет дальше в окошке.
const FULL_KEY = 'blocko.office.fullWin';
const FULL_TITLE = { hall: 'Большой экран', boss: 'Плазма', chill: 'Релакс-видео' };
function fullSaved() { try { return JSON.parse(localStorage.getItem(FULL_KEY) || 'null'); } catch (e) { return null; } }
function fullSave(b) { try { localStorage.setItem(FULL_KEY, JSON.stringify(b)); } catch (e) { /* ок */ } }
/** Рамка большого окна: почти весь экран с полями */
function fullBig() {
  const W = window.innerWidth, H = window.innerHeight, m = W < 640 ? 8 : Math.round(Math.min(W, H) * 0.04);
  return { x: m, y: m, w: W - m * 2, h: H - m * 2 };
}
/** Маленькое окно по умолчанию: справа снизу, 16 : 9 */
function fullSmall() {
  const W = window.innerWidth, H = window.innerHeight;
  const w = Math.min(W - 24, Math.max(280, Math.round(W * 0.32))), h = Math.round(w * 9 / 16) + 44;
  return { x: W - w - 16, y: H - h - 96, w, h };
}
const fullClamp = (b) => {
  const W = window.innerWidth, H = window.innerHeight;
  const w = Math.max(240, Math.min(W, b.w)), h = Math.max(180, Math.min(H, b.h));
  return { w, h, x: Math.max(0, Math.min(W - w, b.x)), y: Math.max(0, Math.min(H - h, b.y)) };
};
/** Большое ли окно: занимает почти весь экран — тогда офис вокруг затемнён */
const fullIsBig = (b) => b.w >= window.innerWidth * 0.75 && b.h >= window.innerHeight * 0.7;

const canSetFor = (which) => (which === 'boss' ? canSetPlasma() : /^show:/.test(which) ? false : canSetScreen());
function openFull(which) {
  const r = S.office;
  if (!r) return;
  closeFull();
  const live = /^show:/.test(which);
  const sc0 = live ? { mode: 'live' } : cfgOf(which);
  const sc = sc0.mode === 'banner' && demoImg(which) ? { ...sc0, image: demoImg(which) } : sc0;
  const el = document.createElement('div');
  el.id = 'cityFull';
  el.className = 'city-full is-big';
  el.innerHTML = '<div class="city-full-win" role="dialog"></div>';
  const win = el.firstElementChild;
  win.setAttribute('aria-label', live ? 'Показ во весь экран' : which === 'boss' ? 'Плазма во весь экран' : which === 'chill' ? 'Релакс-видео во весь экран' : 'Большой экран во весь экран');
  let inner;
  if (sc.mode === 'video' && sc.video) {
    const src = Dr().ytEmbed(sc.video, sc.videos).replace('mute=1', 'mute=0').replace('controls=0', 'controls=1').replace('&disablekb=1', '') + `&enablejsapi=1&origin=${encodeURIComponent(location.origin)}`;
    inner = `<iframe src="${esc(src)}" title="Видео" allow="autoplay; encrypted-media; picture-in-picture; fullscreen" allowfullscreen referrerpolicy="strict-origin-when-cross-origin"></iframe>`;
  } else if (live) inner = '<video autoplay playsinline muted></video>';
  else if (sc.mode === 'banner' && sc.image) inner = `<img alt="Баннер" src="${esc(sc.image)}" />`;
  else if (sc.mode !== 'board' && r.slides && r.slides[which]) inner = `<img alt="${esc(tr(SLIDE_TITLE[sc.mode] || ''))}" src="${r.slides[which].canvas.toDataURL('image/png')}" />`;
  else inner = '<canvas aria-label="Доска проекта"></canvas>';
  const b = (id, icon, label, title) => `<button type="button" data-full="${id}" title="${title || label}" aria-label="${title || label}"><i data-lucide="${icon}"></i>${label ? `<span>${label}</span>` : ''}</button>`;
  win.innerHTML = `<div class="city-full-head" data-full="drag">
      <span class="city-full-title">${live ? esc(`${tr('Показ')}: ${showWho(S.showView[which.slice(5)] ? S.showView[which.slice(5)].uid : '')}`) : FULL_TITLE[which] || ''}</span>
      ${sc.mode === 'video' || live ? b('pause', 'pause', '', 'Пауза') : ''}
      ${canSetFor(which) && (which === 'chill' || /^(banner|video|stats)$/.test(sc.mode)) ? b('setup', 'settings-2', which === 'chill' ? 'Что показывать' : sc.mode === 'banner' ? 'Сменить картинку' : sc.mode === 'video' ? 'Ссылки на видео' : 'Какие показатели') : ''}
      ${b('size', 'minimize-2', '', 'Уменьшить окно')}
      ${b('exit', 'x', '', 'Закрыть')}
    </div>
    <div class="city-full-body">${inner}<div class="city-full-shield"></div></div>
    <span class="city-full-grip" data-grip="nw"></span><span class="city-full-grip" data-grip="ne"></span><span class="city-full-grip" data-grip="sw"></span><span class="city-full-grip" data-grip="se"><i data-lucide="move-diagonal-2"></i></span>`;
  document.body.appendChild(el);
  const fr = win.querySelector('iframe');
  // подписка на состояние плеера (пауза, игра)
  if (fr) fr.addEventListener('load', () => { try { fr.contentWindow.postMessage(JSON.stringify({ event: 'listening', id: 'cityFull', channel: 'widget' }), '*'); } catch (e) { /* ок */ } });
  S.fullOn = { which, mode: sc.mode, el, win, big: true, playing: true };
  if (live) refreshShowWin(which.slice(5));
  if (window.lucide) window.lucide.createIcons({ nodes: [el] });
  fullPlace(fullBig());
  win.querySelector('[data-full=exit]').addEventListener('click', closeFull);
  win.querySelector('[data-full=size]').addEventListener('click', () => {
    const f = S.fullOn; if (!f) return;
    if (f.big) { const s = fullSaved(); fullPlace(fullClamp(s && !fullIsBig(s) ? s : fullSmall())); } else fullPlace(fullBig());
  });
  const st = win.querySelector('[data-full=setup]');
  if (st) st.addEventListener('click', () => { closeFull(); if (which === 'chill') openRelaxSetup(); else if (sc.mode === 'banner') pickBanner(which); else if (sc.mode === 'video') openVideoSetup(which); else openStatsSetup(); });
  const ps = win.querySelector('[data-full=pause]');
  if (ps) ps.addEventListener('click', () => fullPlay(!S.fullOn.playing));
  // перетащить за шапку, растянуть за угол; пока тянем, видео не перехватывает мышь
  const drag = (e, how) => {
    if (e.button > 0 || (e.target.closest('button') && how === 'move')) return;
    e.preventDefault();
    const f = S.fullOn; if (!f) return;
    const start = { x: e.clientX, y: e.clientY, b: { ...f.box } };
    el.classList.add('is-drag');
    const move = (ev) => {
      const dx = ev.clientX - start.x, dy = ev.clientY - start.y, o = start.b;
      let n;
      if (how === 'move') n = { ...o, x: o.x + dx, y: o.y + dy };
      else {
        n = { ...o };
        if (how.includes('e')) n.w = o.w + dx;
        if (how.includes('s')) n.h = o.h + dy;
        if (how.includes('w')) { n.w = o.w - dx; n.x = o.x + o.w - Math.max(240, n.w); }
        if (how.includes('n')) { n.h = o.h - dy; n.y = o.y + o.h - Math.max(180, n.h); }
      }
      fullPlace(fullClamp(n), true);
    };
    const up = () => {
      removeEventListener('pointermove', move); removeEventListener('pointerup', up); removeEventListener('pointercancel', up);
      el.classList.remove('is-drag');
      const f2 = S.fullOn; if (!f2) return;
      if (!f2.big) fullSave(f2.box);
      refreshFull();
    };
    addEventListener('pointermove', move); addEventListener('pointerup', up); addEventListener('pointercancel', up);
  };
  win.querySelector('[data-full=drag]').addEventListener('pointerdown', (e) => drag(e, 'move'));
  win.querySelector('[data-full=drag]').addEventListener('dblclick', (e) => { if (!e.target.closest('button')) win.querySelector('[data-full=size]').click(); });
  win.querySelectorAll('[data-grip]').forEach((g) => g.addEventListener('pointerdown', (e) => drag(e, g.dataset.grip)));
  // клик по затемнению вокруг большого окна — закрыть
  el.addEventListener('pointerdown', (e) => { if (e.target === el && S.fullOn && S.fullOn.big) closeFull(); });
  refreshFull();
}
/** Поставить окно в рамку b; большое — с затемнением, маленькое — офис вокруг живой */
function fullPlace(b, live) {
  const f = S.fullOn; if (!f) return;
  f.box = b;
  Object.assign(f.win.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
  const big = fullIsBig(b);
  if (big !== f.big) {
    f.big = big;
    f.el.classList.toggle('is-big', big);
    const sz = f.win.querySelector('[data-full=size]');
    sz.title = big ? 'Уменьшить окно' : 'Развернуть';
    sz.setAttribute('aria-label', sz.title);
    sz.innerHTML = `<i data-lucide="${big ? 'minimize-2' : 'maximize-2'}"></i>`;
    if (window.lucide) window.lucide.createIcons({ nodes: [sz] });
    if (!big) { keys.clear(); toast('Окно уменьшено: можно ходить по офису, видео играет дальше.'); }
  }
  if (!live) refreshFull();
}
/** Пауза и продолжение ролика YouTube в окне (команды плееру через postMessage) */
function fullPlay(on) {
  const f = S.fullOn; if (!f) return;
  const vd = f.win.querySelector('video');
  if (vd) { if (on) vd.play().catch(() => {}); else vd.pause(); fullPlayIcon(on); return; }
  const fr = f.win.querySelector('iframe');
  if (fr && fr.contentWindow) fr.contentWindow.postMessage(JSON.stringify({ event: 'command', func: on ? 'playVideo' : 'pauseVideo', args: [] }), '*');
  fullPlayIcon(on);
}
function fullPlayIcon(on) {
  const f = S.fullOn; if (!f) return;
  f.playing = on;
  const ps = f.win.querySelector('[data-full=pause]');
  if (!ps || ps.dataset.on === String(on)) return;
  ps.dataset.on = String(on);
  ps.title = on ? 'Пауза' : 'Продолжить'; ps.setAttribute('aria-label', ps.title);
  ps.innerHTML = `<i data-lucide="${on ? 'pause' : 'play'}"></i>`;
  if (window.lucide) window.lucide.createIcons({ nodes: [ps] });
}
// плеер сообщает, играет ли ролик: кнопка не врёт, если паузу нажали прямо в видео
window.addEventListener('message', (e) => {
  const f = S.fullOn;
  if (!f || f.mode !== 'video' || !/^https:\/\/www\.youtube(-nocookie)?\.com$/.test(e.origin)) return;
  let d; try { d = typeof e.data === 'string' ? JSON.parse(e.data) : e.data; } catch (x) { return; }
  const st = d && d.event === 'infoDelivery' && d.info ? d.info.playerState : d && d.event === 'onStateChange' ? d.info : undefined;
  if (st === 1) fullPlayIcon(true); else if (st === 2 || st === 0) fullPlayIcon(false);
});
/** Что крутить на релакс-экране: готовые ролики или своя ссылка. Меняют владелец и редакторы */
function openRelaxSetup() {
  const cur = relaxCfg().video;
  const list = Dr().RELAX_VIDEOS;
  const own = list.some((v) => v.id === cur) ? '' : cur;
  const canTeam = canSetScreen();
  const sndNow = S.chillMine === 'video' ? 'me' : chillVideoSound() ? 'all' : 'off';
  const opt = (v) => `<label class="flex items-center gap-3 rounded-xl border border-gray-200 dark:border-gray-700 p-3 cursor-pointer has-[:checked]:border-blue-500 has-[:checked]:bg-blue-50 dark:has-[:checked]:bg-blue-950/40">
      <input type="radio" name="rxPick" value="${v.id}" class="accent-blue-600" ${cur === v.id ? 'checked' : ''} />
      <i data-lucide="${v.icon}" class="w-5 h-5 shrink-0 text-blue-600"></i>
      <span class="min-w-0"><span class="block font-semibold">${esc(v.name)}</span><span class="block text-xs text-gray-500">${esc(v.note)}</span></span></label>`;
  openSheet('Релакс-видео в чилл-зоне', `<form id="rxForm" class="grid gap-2">
    ${list.map(opt).join('')}
    <label class="flex items-start gap-3 rounded-xl border border-gray-200 dark:border-gray-700 p-3 cursor-pointer has-[:checked]:border-blue-500 has-[:checked]:bg-blue-50 dark:has-[:checked]:bg-blue-950/40">
      <input type="radio" name="rxPick" value="own" class="mt-1 accent-blue-600" ${own ? 'checked' : ''} />
      <i data-lucide="youtube" class="w-5 h-5 mt-0.5 shrink-0 text-blue-600"></i>
      <span class="min-w-0 grow"><span class="block font-semibold">Свой ролик YouTube</span><span class="block text-xs text-gray-500 mb-2">Природа, камин, аквариум — что команде приятно.</span>
      <input id="rxUrl" type="url" inputmode="url" placeholder="Ссылка на ролик YouTube" value="${own ? `https://youtu.be/${esc(own)}` : ''}" class="w-full h-10 rounded-lg border border-gray-200 dark:border-gray-700 bg-white dark:bg-gray-900 px-3 text-sm" /></span></label>
    <div class="mt-2 font-medium">Звук видео</div>
    ${[['all', 'volume-2', 'Слышно всем', 'Звук видео вместо музыки у всех в чилл-зоне'], ['me', 'headphones', 'Только мне', 'У остальных остаётся музыка'], ['off', 'volume-x', 'Без звука', 'Видео без звука, играет музыка']].map(([v, ic, t, n]) => `<label class="flex items-center gap-3 rounded-xl border border-gray-200 dark:border-gray-700 p-2.5 cursor-pointer has-[:checked]:border-blue-500 has-[:checked]:bg-blue-50 dark:has-[:checked]:bg-blue-950/40${v === 'all' && !canTeam ? ' opacity-50' : ''}">
      <input type="radio" name="rxSound" value="${v}" class="accent-blue-600" ${v === sndNow ? 'checked' : ''} ${v === 'all' && !canTeam ? 'disabled' : ''} />
      <i data-lucide="${ic}" class="w-5 h-5 shrink-0 text-blue-600"></i>
      <span class="min-w-0"><span class="block font-semibold">${t}</span><span class="block text-xs text-gray-500">${n}</span></span></label>`).join('')}
    <p class="text-xs text-gray-500">Если звук включили для всех, каждый может выключить его у себя на экране чилл-зоны.${canTeam ? '' : ' Видео для всех меняют руководитель и редакторы.'}</p>
    <p id="rxErr" class="hidden text-sm text-red-600"></p>
    <button type="submit" class="mt-2 h-11 rounded-xl bg-blue-600 text-white font-semibold">Показать на экране</button>
  </form>`);
  const form = $('rxForm'), err = $('rxErr');
  if (!canTeam) form.querySelectorAll('input[name=rxPick], #rxUrl').forEach((el) => { el.disabled = true; });
  $('rxUrl').addEventListener('input', () => { form.querySelector('input[value=own]').checked = true; });
  form.addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const pick = (form.querySelector('input[name=rxPick]:checked') || {}).value;
    const id = pick === 'own' ? Dr().ytId($('rxUrl').value) : pick;
    if (!id) { err.textContent = 'Не похоже на ссылку YouTube. Скопируйте адрес ролика из браузера.'; err.classList.remove('hidden'); return; }
    const snd = (form.querySelector('input[name=rxSound]:checked') || {}).value || 'off';
    setChillMine(snd === 'me' ? 'video' : '');
    const v = { mode: 'video', video: id, sound: snd === 'all' ? 'all' : 'music' };
    const prev = S.board.chillScreen || {};
    closeSheet();
    toast(snd === 'all' ? 'Видео со звуком для всех в чилл-зоне.' : snd === 'me' ? 'Звук видео слышите только вы.' : 'Видео без звука, играет музыка.');
    // видео и звук для всех меняют руководитель и редакторы; остальным — только своя настройка
    if (!canTeam || (prev.video === v.video && (prev.sound === 'all' ? 'all' : 'music') === v.sound && prev.mode === 'video')) return;
    S.board.chillScreen = v;
    if (DEMO || !S.boardId) return;
    try {
      await db.collection('boards').doc(S.boardId).update({ chillScreen: v, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
    } catch (e) { toast('Не получилось сохранить настройку экрана. Проверьте права в проекте.'); }
  });
}
function closeFull() {
  const f = S.fullOn;
  if (!f) return;
  S.fullOn = null;
  f.el.remove();
}
/** Доска в окне рисуется заново при каждом изменении задач и при смене размера окна */
function refreshFull() {
  const f = S.fullOn, r = S.office;
  if (!f || f.mode !== 'board' || !r || !r.paintBoardOn) return;
  const cv = f.el.querySelector('canvas');
  if (!cv) return;
  const body = f.win.querySelector('.city-full-body');
  const bw = Math.max(1, body.clientWidth), bh = Math.max(1, body.clientHeight);
  // холст постоянной ширины: в любом окне доска выглядит одинаково крупно
  cv.width = 1600; cv.height = Math.round(1600 * Math.max(0.3, Math.min(1.5, bh / bw)));
  const tabId = f.which === 'boss' ? (S.tabs[0] ? S.tabs[0].id : 'default') : (S.tabs[S.screenTab] ? S.tabs[S.screenTab].id : 'default');
  const columns = ((S.board && S.board.columns) || []).filter((c) => String(c.spaceId || 'default') === tabId);
  r.paintBoardOn(cv, columns, S.cards);
}
window.addEventListener('resize', () => { const f = S.fullOn; if (!f) return; fullPlace(f.big ? fullBig() : fullClamp(f.box)); });
// пока окно большое, клавиши не двигают героя, Esc — закрыть; маленькое окно клавиши не трогает
document.addEventListener('keydown', (e) => { if (!S.fullOn || !S.fullOn.big) return; e.stopPropagation(); if (e.key === 'Escape') { e.preventDefault(); closeFull(); } }, true);

/** Задачи проекта: большой экран (только просмотр) и шторки «Задачи команды», «Мои задачи». Слушаем, пока открыт проект */
function watchScreen(on) {
  if (S.cardsUnsub) { S.cardsUnsub(); S.cardsUnsub = null; }
  clearTimeout(S.screenTimer);
  S.cards = [];
  if (!on || !S.boardId) return;
  S.meets = [];
  if (DEMO) { S.cards = demoCards(); drawScreen(); if (drawers) drawers.refresh('cards'); S.meets = demoMeets(); meetsChanged(); return; }
  try {
    const boardId = S.boardId;
    // настройка большого экрана меняется у всех сразу
    const offBoard = db.collection('boards').doc(boardId).onSnapshot((d) => {
      if (boardId !== S.boardId || !S.board || !d.exists) return;
      // экраны, план недели и логотип меняются у всех сразу
      const dd = d.data();
      const keys = ['officeScreen', 'bossScreen', 'chillScreen', 'weekPlan', 'bossLogo', 'bossBook', 'officeClock', 'officeNewYear', 'look', 'officeGlass', 'title', 'tags'];
      if (keys.every((k) => !(k in dd) || JSON.stringify(dd[k]) === JSON.stringify(S.board[k]))) return;
      for (const k of keys) if (k in dd) S.board[k] = dd[k]; else if (k !== 'title' && k !== 'tags') S.board[k] = null;
      drawScreen(); applyGlass(); renderPlace(true);
    }, () => {});
    S.cardsUnsub = db.collection('boards').doc(boardId).collection('cards').onSnapshot((snap) => {
      if (boardId !== S.boardId) return;
      S.cards = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      if (drawers) drawers.refresh('cards');
      clearTimeout(S.screenTimer);
      S.screenTimer = setTimeout(drawScreen, 400);
    }, () => { /* нет доступа — экран останется пустым */ });
    const offMeets = db.collection('boards').doc(boardId).collection('meets').onSnapshot((snap) => {
      if (boardId !== S.boardId) return;
      S.meets = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      meetsChanged();
    }, () => { S.meets = []; });
    const offCards = S.cardsUnsub;
    S.cardsUnsub = () => { offCards(); offBoard(); offMeets(); };
  } catch (e) { /* без базы */ }
}

function demoCards() {
  const titles = ['Сверстать лендинг', 'Созвон с клиентом', 'Обновить прайс', 'Пост в Telegram', 'Отчёт за неделю', 'Проверить оплату', 'Макет баннера', 'Ответить на отзывы'];
  const cols = ((S.board && S.board.columns) || []).map((c) => c.id);
  // в демо у задач есть исполнители, направления и сроки — стенды в кабинете руководителя не пустые
  const who = ['demo0', 'demo1', 'demo2', 'demo0', 'demo3', 'demo1', 'demo2', 'demo3'];
  const area = ['tg_design', 'tg_sales', 'tg_mk', 'tg_design', 'tg_sales', 'tg_sales', 'tg_design', 'tg_mk'];
  const day = (k) => { const d = new Date(Date.now() + k * 86400000); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  return titles.map((t, i) => ({ id: `d${i}`, title: t, columnId: cols[i % Math.max(1, cols.length)], order: i, tags: [`tag_user_${who[i]}`, area[i]], dueDate: day([-2, 1, -1, 3, 2, -3, 0, -1][i]), updatedAt: Date.now() - i * 9 * 3600000 }));
}

/** Места тарифа владельца проекта: руководитель + места команды */
/** Сотрудник сообщает комнате, сколько мест в офисе: гость не видит тариф и строит этаж по этому числу */
function tellSeats() {
  if (GUEST || DEMO || !S.seatsKnown || !room.api || !S.live) return;
  room.api.send({ t: 'seats', n: S.seats });
}
/** Гость: этаж такой же, как у сотрудников */
function seatsFromRoom(n) {
  if (!GUEST || !Number.isInteger(n) || n < 1) return;
  S.seatsFromRoom = true;
  if (n === S.seats) return;
  S.seats = n; buildOffice();
  // этаж перестроился: точка «в переговорную» — по новому плану
  const r = S.office;
  if (S.invite && S.invite.meet && r && r.plan && r.plan.meetingTable) S.invite.pt = { x: r.x + r.plan.meetingTable.x, z: r.z + r.plan.meetingTable.z + 2.2 };
}
async function loadSeats(board) {
  if (DEMO) return 7; // директор + 6 кабинетов: обе стороны блока заполнены от окна, симметрично
  // гость: места владельца пришли с сервера при входе — офис тот же, что видят сотрудники
  if (GUEST && S.guest) return Office.seatsFor(typeof S.guest.editorsLimit === 'number' ? { editorsLimit: S.guest.editorsLimit } : null);
  try {
    const snap = await db.collection('billing').doc(board.owner).get();
    return Office.seatsFor(snap.exists ? snap.data() : null);
  } catch (e) { return Office.seatsFor(null); }
}

// ---------- сообщения коллегам ----------
const pubUser = (u) => ({ name: (u && u.name) || 'Участник', avatar: (u && u.avatar) || null, customAvatar: (u && u.customAvatar) || null });

/** Личное сообщение — тем же форматом, что и в личном кабинете Blocko */
async function sendDm(other, text) {
  if (DEMO) return true;
  const me = S.uid;
  const users = (S.board && S.board.users) || {};
  const tid = [me, other].sort().join('_');
  const FV = firebase.firestore.FieldValue;
  const tRef = db.collection('dms').doc(tid);
  const myPub = pubUser({ ...(users[me] || {}), name: (users[me] && users[me].name) || S.name });
  const batch = db.batch();
  batch.set(tRef, {
    members: [me, other].sort(),
    users: { [me]: myPub, [other]: pubUser(users[other]) },
    lastMessage: { text: text.replace(/\s+/g, ' ').slice(0, 140), from: me, at: Date.now() },
    updatedAt: FV.serverTimestamp(),
    unread: { [other]: FV.increment(1), [me]: 0 },
    readAt: { [me]: Date.now() },
  }, { merge: true });
  batch.set(tRef.collection('messages').doc(), { text, user: { id: me, ...myPub }, clientTs: Date.now(), timestamp: FV.serverTimestamp() });
  await batch.commit();
  return true;
}

// ---------- запланированные созвоны (этап 11) ----------
const hhmm = (ms) => { const d = new Date(ms); return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
/** Дата созвона на языке сайта: «пт, 18 дек., 15:00» */
const whenLocal = (ms) => new Date(ms).toLocaleString((window.BlockoI18n && window.BlockoI18n.locale) || 'ru-RU', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const myTz = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone || 'Europe/Kyiv'; } catch (e) { return 'Europe/Kyiv'; } };
const invitedMe = (m) => !m.invite || !m.invite.length || m.invite.includes(S.uid) || m.by === S.uid;
const canEditMeet = (m) => canAssign() || (m && m.by === S.uid);
function upcomingMeets(now = Date.now()) {
  return S.meets.map((m) => ({ ...m, next: ML.nextStart(m, now) }))
    .filter((m) => m.next && m.next < now + 7 * 864e5).sort((a, b) => a.next - b.next);
}
function joinableMeet(now = Date.now()) {
  return upcomingMeets(now).find((m) => invitedMe(m) && ML.joinable(m, now)) || null;
}
function teamMeetsCount() {
  const now = Date.now(), end = new Date(); end.setHours(23, 59, 59, 999);
  return upcomingMeets(now).filter((m) => invitedMe(m) && m.next <= end.getTime()).length;
}
function teamMeetsHtml() {
  const now = Date.now();
  const list = upcomingMeets(now).filter(invitedMe).slice(0, 12);
  const today = new Date().toDateString();
  const rows = list.map((m) => {
    const live = now >= m.next;
    const join = ML.joinable(m, now);
    const when = new Date(m.next).toDateString() === today ? hhmm(m.next) : whenLocal(m.next).split(', ').slice(0, 2).join(' ');
    const sub = [live ? 'идёт сейчас' : `${m.dur} мин`, m.repeat ? ML.REPEAT_TEXT[m.repeat] : '', m.room === 'hall' ? 'зал' : 'переговорная'].filter(Boolean).join(' · ');
    return `<div class="city-row"><span class="w-14 shrink-0 text-xs font-semibold ${live ? 'text-emerald-600' : 'text-gray-500'}">${esc(when)}</span>
      <span class="min-w-0 flex-1"><span class="block font-medium leading-snug break-words">${esc(m.title)}</span><span class="block text-xs text-gray-500 truncate">${esc(sub)}</span></span>
      ${join ? `<button type="button" class="city-mini is-main" data-meet-join="${esc(m.id)}">Присоединиться</button>` : ''}
      ${canEditMeet(m) ? `<button type="button" class="city-mini" data-meet-edit="${esc(m.id)}" title="Изменить" aria-label="Изменить созвон"><i data-lucide="pencil" class="w-3.5 h-3.5"></i></button>` : ''}</div>`;
  }).join('');
  return `<div class="city-sub">Созвоны команды</div>${rows || '<div class="city-empty">Запланированных созвонов нет.</div>'}
    ${canAssign() ? '<button type="button" class="city-act mt-2" data-meet-new><span>Запланировать созвон</span></button>' : ''}`;
}
function bindMeets(body) {
  body.querySelectorAll('[data-meet-join]').forEach((b) => b.addEventListener('click', () => joinMeet(b.dataset.meetJoin)));
  body.querySelectorAll('[data-meet-edit]').forEach((b) => b.addEventListener('click', () => openMeetPlan(b.dataset.meetEdit)));
  const nb = body.querySelector('[data-meet-new]');
  if (nb) nb.addEventListener('click', () => openMeetPlan(''));
}
function meetsChanged() {
  if (drawers) drawers.refresh('meetings');
  renderPlace(true);
  // пришли по ссылке из уведомления: city.html?b=…&meet=…
  const want = params.get('meet');
  if (want && !S.meetLinkDone && S.office) {
    const m = S.meets.find((x) => x.id === want);
    if (m) {
      S.meetLinkDone = true;
      if (ML.joinable(m, Date.now())) joinMeet(m.id);
      else toast(`Созвон «${m.title}»: ${ML.nextStart(m, Date.now()) ? whenLocal(ML.nextStart(m, Date.now())) : 'уже прошёл'}. Список — в шторке «Встречи».`);
    }
  }
}
function demoMeets() {
  const t = Math.ceil((Date.now() + 5 * 60000) / 300000) * 300000;
  return [
    { id: 'dm1', title: 'Планёрка команды', at: t, dur: 20, repeat: 'weekdays', tz: myTz(), room: 'meeting', invite: [], by: 'me' },
    { id: 'dm2', title: 'Демо для клиента', at: t + 3 * 3600e3, dur: 45, repeat: '', tz: myTz(), room: 'hall', invite: [], by: 'demo0' },
  ];
}

/** Присоединиться: в офис, на свободное место в переговорной (или зале), микрофон включён */
function joinMeet(id) {
  const m = S.meets.find((x) => x.id === id);
  if (!m) return;
  closeSheet();
  if (S.atPc) closePc();
  if (S.room !== S.office) goOffice(true);
  const r = S.office;
  if (!r) { toast('Офис ещё загружается. Попробуйте через секунду.'); return; }
  const zone = m.room === 'hall' ? 'hall' : 'meeting';
  const taken = takenChairs();
  const free = r.chairs.filter((c) => c.zone === zone && !taken.has(c.i));
  if (!free.length) { toast('Свободных мест нет — можно постоять рядом, вас всё равно слышно.'); return; }
  const k = free[0].i;
  seatOn(k);
  if (voice && voice.mode() === 'off') { voice.setMode('on'); toast(`Созвон «${m.title}»: вы на месте, микрофон включён.`); } else toast(`Созвон «${m.title}»: вы на месте.`);
}

function onMeetPing(m) {
  knockSound();
  const t = esc(m.title || 'Созвон');
  askCard(m.kind === 'soon' ? `Через 10 минут созвон <b>«${t}»</b>.` : `Созвон <b>«${t}»</b> начался.`,
    [{ label: 'Присоединиться', onClick: () => joinMeet(m.id) }, { label: 'Позже', onClick: () => {} }], 120000);
  if (drawers) drawers.refresh('meetings');
}

/** Запланировать или изменить созвон */
function openMeetPlan(id) {
  const m = id ? S.meets.find((x) => x.id === id) : null;
  if (id && !m) return;
  const start = m ? new Date(ML.nextStart(m, Date.now()) || m.at) : new Date(Math.ceil((Date.now() + 30 * 60000) / 900000) * 900000);
  const pad = (n) => String(n).padStart(2, '0');
  const dateVal = `${start.getFullYear()}-${pad(start.getMonth() + 1)}-${pad(start.getDate())}`;
  const timeVal = `${pad(start.getHours())}:${pad(start.getMinutes())}`;
  const b = S.board || {};
  const team = membersSorted().filter((u) => u !== S.uid);
  const inv = new Set(m ? m.invite || [] : []);
  const sel = (idv, opts, cur) => `<select id="${idv}" class="mt-1 w-full h-10 rounded-lg bg-gray-100 dark:bg-gray-800 px-2 text-sm text-gray-900 dark:text-gray-100">${opts.map(([v, t]) => `<option value="${v}" ${String(cur) === String(v) ? 'selected' : ''}>${esc(t)}</option>`).join('')}</select>`;
  const lbl = 'text-xs text-gray-500';
  openSheet(m ? 'Изменить созвон' : 'Запланировать созвон', `<form id="mpForm" class="grid gap-3">
    <input id="mpTitle" maxlength="120" required placeholder="Название, например «Планёрка»" value="${esc(m ? m.title : '')}" class="w-full h-11 rounded-xl bg-gray-100 dark:bg-gray-800 px-3 outline-none focus:ring-4 focus:ring-blue-500/20" />
    <div class="grid grid-cols-2 gap-2">
      <label class="${lbl}">Дата<input id="mpDate" type="date" required value="${dateVal}" class="mt-1 w-full h-10 rounded-lg bg-gray-100 dark:bg-gray-800 px-2 text-sm text-gray-900 dark:text-gray-100" /></label>
      <label class="${lbl}">Время<input id="mpTime" type="time" required value="${timeVal}" class="mt-1 w-full h-10 rounded-lg bg-gray-100 dark:bg-gray-800 px-2 text-sm text-gray-900 dark:text-gray-100" /></label>
      <label class="${lbl}">Длительность${sel('mpDur', [[15, '15 минут'], [30, '30 минут'], [45, '45 минут'], [60, '1 час'], [90, '1,5 часа'], [120, '2 часа']], m ? m.dur : 30)}</label>
      <label class="${lbl}">Повтор${sel('mpRep', [['', 'Один раз'], ['daily', 'Каждый день'], ['weekdays', 'По будням'], ['weekly', 'Каждую неделю']], m ? m.repeat || '' : '')}</label>
    </div>
    <label class="${lbl}">Где${sel('mpRoom', [['meeting', 'Переговорная'], ['hall', 'Зал презентаций']], m ? m.room : 'meeting')}</label>
    <div><div class="${lbl} mb-1">Кого позвать</div>
      <label class="flex items-center gap-2 text-sm py-1"><input type="checkbox" id="mpAll" class="accent-blue-600" ${inv.size ? '' : 'checked'} /> Всю команду</label>
      <div id="mpPeople" class="grid gap-1 pl-6 ${inv.size ? '' : 'hidden'}">${team.map((u) => `<label class="flex items-center gap-2 text-sm"><input type="checkbox" value="${esc(u)}" class="accent-blue-600" ${inv.has(u) ? 'checked' : ''} /> ${esc(((b.users || {})[u] || {}).name || 'Участник')}</label>`).join('') || '<span class="text-xs text-gray-500">В команде пока только вы.</span>'}</div>
    </div>
    <label class="flex items-center gap-2 text-sm"><input id="mpChat" type="checkbox" checked class="accent-blue-600" /> Написать в чат проекта</label>
    <p class="text-xs text-gray-500">Приглашённым сразу уйдёт уведомление, потом — за 10 минут и в начале. В переговорной появится кнопка «Присоединиться».</p>
    <p id="mpErr" class="hidden text-sm text-red-600"></p>
    <button id="mpSave" type="submit" class="h-11 rounded-xl bg-blue-600 text-white font-semibold">${m ? 'Сохранить' : 'Запланировать'}</button>
    ${m ? '<button id="mpDel" type="button" class="h-10 rounded-xl text-red-600 font-medium hover:bg-red-50 dark:hover:bg-red-950/40">Отменить созвон</button>' : ''}
  </form>`);
  $('mpAll').addEventListener('change', () => $('mpPeople').classList.toggle('hidden', $('mpAll').checked));
  const fail = (t) => { $('mpErr').textContent = t; $('mpErr').classList.remove('hidden'); };
  $('mpForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const [y, mo, d] = $('mpDate').value.split('-').map(Number);
    const [h, mi] = $('mpTime').value.split(':').map(Number);
    if (!y || h == null) return fail('Укажите дату и время.');
    const tz = myTz();
    const invite = $('mpAll').checked ? [] : [...$('mpPeople').querySelectorAll('input:checked')].map((x) => x.value);
    if (!$('mpAll').checked && !invite.length) return fail('Отметьте, кого позвать, или выберите всю команду.');
    const meet = { title: $('mpTitle').value, at: ML.zonedMs(y, mo, d, h, mi, tz), dur: Number($('mpDur').value), repeat: $('mpRep').value, room: $('mpRoom').value, tz, invite };
    if (!ML.normMeet(meet)) return fail('Нужно название.');
    const btn = $('mpSave'); btn.disabled = true;
    try {
      if (DEMO) {
        const n = { ...ML.normMeet(meet), id: m ? m.id : `dm${Date.now()}`, by: S.uid };
        S.meets = m ? S.meets.map((x) => (x.id === m.id ? n : x)) : [...S.meets, n];
        meetsChanged();
      } else {
        await window.BlockoAPI.call('meetSave', { boardId: S.boardId, id: m ? m.id : '', meet, chat: $('mpChat').checked });
      }
      closeSheet();
      toast(m ? 'Созвон изменён.' : `Созвон запланирован: ${whenLocal(meet.at)}. Команда получила приглашение.`);
    } catch (e) { btn.disabled = false; fail((e && e.message) || 'Не получилось сохранить. Проверьте интернет.'); }
  });
  if (m) $('mpDel').addEventListener('click', async () => {
    try {
      if (DEMO) { S.meets = S.meets.filter((x) => x.id !== m.id); meetsChanged(); } else await window.BlockoAPI.call('meetDelete', { boardId: S.boardId, id: m.id });
      closeSheet(); toast('Созвон отменён.');
    } catch (e) { fail((e && e.message) || 'Не получилось отменить.'); }
  });
}

// ---------- стук в кабинет, приглашения, задачи из офиса ----------
const canAssign = () => {
  if (DEMO) return true;
  const b = S.board || {};
  return !!S.uid && (b.owner === S.uid || ((b.users || {})[S.uid] || {}).role === 'editor');
};
const personName = (uid) => { const p = S.people.get(uid); return (p && p.name) || ((((S.board || {}).users || {})[uid] || {}).name) || 'Коллега'; };

function knockTo(uid, kind) {
  if (DEMO) { demoKnock(uid, kind); return; }
  send({ t: 'knock', to: uid, kind });
}
function demoKnock(uid, kind) {
  toast(kind === 'knock' ? 'Постучали. Ждём ответа…' : 'Позвали. Ждём ответа…');
  setTimeout(() => onKnockAns({ from: uid, name: personName(uid), kind, ans: kind === 'knock' ? 'in' : 'go' }), 1800);
}

/** Тук-тук: короткий звук, чтобы стук заметили и с выключенным экраном офиса */
function knockSound() {
  try {
    const AC = window.AudioContext || window.webkitAudioContext;
    const ctx = S.knockCtx || (S.knockCtx = new AC());
    if (ctx.state === 'suspended') ctx.resume();
    [0, 0.18].forEach((dt) => {
      const t = ctx.currentTime + dt, o = ctx.createOscillator(), g = ctx.createGain();
      o.type = 'triangle'; o.frequency.setValueAtTime(180, t); o.frequency.exponentialRampToValueAtTime(90, t + 0.08);
      g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(0.5, t + 0.005); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.12);
      o.connect(g); g.connect(ctx.destination); o.start(t); o.stop(t + 0.15);
    });
  } catch (e) { /* без звука */ }
}

/** Карточка сверху: кто стучит или зовёт, и две кнопки ответа */
function askCard(html, buttons, ms = 45000) {
  let box = $('cityAsk');
  if (!box) {
    box = document.createElement('div');
    box.id = 'cityAsk';
    box.className = 'city-hud fixed z-50 left-1/2 -translate-x-1/2 top-20 w-[min(92vw,360px)] rounded-2xl backdrop-blur-xl backdrop-saturate-150 border border-white/50 dark:border-white/10 shadow-xl px-3 py-2.5';
    box.setAttribute('role', 'alertdialog');
    document.body.appendChild(box);
  }
  box.innerHTML = `<div class="text-sm leading-snug">${html}</div><div class="city-chips mt-2"></div>`;
  const row = box.lastElementChild;
  const close = () => { box.classList.add('hidden'); clearTimeout(S.askTimer); };
  buttons.forEach((b, k) => {
    const el = document.createElement('button');
    el.type = 'button';
    el.className = 'city-act' + (k === 0 ? ' is-main' : '');
    el.innerHTML = `<span>${esc(b.label)}</span>`;
    el.addEventListener('click', () => { close(); b.onClick(); });
    row.appendChild(el);
  });
  box.classList.remove('hidden');
  clearTimeout(S.askTimer);
  S.askTimer = setTimeout(close, ms);
  icons();
}

function onKnock(m) {
  knockSound();
  const who = esc(m.name || personName(m.from));
  const answer = (ans) => {
    if (ans === 'in') S.letGuests[m.from] = Date.now() + 120000;
    if (ans === 'go') goInvite(m.from, m.kind, m.name);
    send({ t: 'knockAns', to: m.from, kind: m.kind, ans });
  };
  if (m.kind === 'knock') {
    askCard(`<b>${who}</b> стучит в ваш кабинет.`, [{ label: 'Войдите', onClick: () => answer('in') }, { label: 'Чуть позже', onClick: () => answer('later') }]);
  } else {
    askCard(m.kind === 'meet' ? `<b>${who}</b> зовёт вас в переговорную.` : `<b>${who}</b> зовёт вас к себе в кабинет.`,
      [{ label: 'Иду', onClick: () => answer('go') }, { label: 'Чуть позже', onClick: () => answer('later') }]);
  }
}

function onKnockAns(m) {
  const who = m.name || personName(m.from);
  if (m.ans === 'later') { toast(`${who}: «Чуть позже». Можно написать сообщение.`); return; }
  if (m.kind === 'knock') {
    S.letIn[m.from] = Date.now() + 120000;
    knockSound();
    toast(`${who}: «Войдите». Дверь открыта.`);
  } else toast(m.kind === 'meet' ? `${who} идёт в переговорную.` : `${who} идёт к вам.`);
  renderPlace(true);
}

/** Согласился прийти: стрелка ведёт в переговорную или к кабинету коллеги */
function goInvite(from, kind, name) {
  const r = S.office;
  if (!r) return;
  let pt = null, text = '';
  if (kind === 'meet') {
    const mt = r.plan.meeting;
    pt = { x: r.x + (mt.x1 + mt.x2) / 2, z: r.z + (mt.z1 + mt.z2) / 2 };
    text = 'Вас ждут в переговорной';
  } else {
    const i = S.cabOf && S.cabOf.has(from) ? S.cabOf.get(from) : -1;
    const ds = i >= 0 && r.doorSpots ? r.doorSpots.find((d) => d.i === i) : null;
    if (ds) { pt = { x: ds.x, z: ds.z }; S.letIn[from] = Date.now() + 5 * 60000; }
    text = `Вас ждёт ${name || personName(from)} в своём кабинете`;
  }
  if (!pt) return;
  S.invite = { pt, level: r.level, text, until: Date.now() + 5 * 60000 };
}

function onTaskPing(m) {
  knockSound();
  askCard(`<b>${esc(m.name || personName(m.from))}</b> поставил(а) вам задачу:<br><span class="font-semibold">«${esc(m.title)}»</span>`,
    [{ label: 'Открыть', onClick: () => openPc(`board.html?b=${encodeURIComponent(S.boardId)}${m.card ? `&c=${encodeURIComponent(m.card)}` : ''}`) }, { label: 'Позже', onClick: () => {} }], 60000);
  if (drawers) drawers.refresh('cards');
}

/** Новая задача из офиса: ответственный уже выбран (тот, к кому подошли) */
function openNewTask(uid) {
  const who = personName(uid);
  const tab = S.tabs[S.screenTab] || S.tabs[0];
  const cols = ((S.board && S.board.columns) || []).filter((c) => !c.archived && (S.board.spaces || []).find((sp) => sp.id === String(c.spaceId || 'default') && sp.type === 'crm') == null);
  const sorted = tab ? [...cols.filter((c) => String(c.spaceId || 'default') === tab.id), ...cols.filter((c) => String(c.spaceId || 'default') !== tab.id)] : cols;
  if (!sorted.length) { toast('В проекте пока нет колонок. Создайте колонку на доске.'); return; }
  const spaceName = (c) => { const sp = (S.board.spaces || []).find((x) => x.id === String(c.spaceId || 'default')); return sp && sp.name ? `${sp.name} · ` : ''; };
  openSheet(`Новая задача · ${who}`, `<form id="ntForm" class="grid gap-3">
    <input id="ntTitle" maxlength="300" required placeholder="Что сделать" class="w-full h-11 rounded-xl bg-gray-100 dark:bg-gray-800 px-3 outline-none focus:ring-4 focus:ring-blue-500/20" />
    <textarea id="ntDesc" rows="3" maxlength="5000" placeholder="Подробности (необязательно)" class="w-full rounded-xl bg-gray-100 dark:bg-gray-800 p-3 outline-none focus:ring-4 focus:ring-blue-500/20"></textarea>
    <div class="grid grid-cols-2 gap-2">
      <label class="text-xs text-gray-500">Колонка<select id="ntCol" class="mt-1 w-full h-10 rounded-lg bg-gray-100 dark:bg-gray-800 px-2 text-sm text-gray-900 dark:text-gray-100">${sorted.map((c) => `<option value="${esc(String(c.id))}">${esc(spaceName(c) + (c.name || 'Колонка'))}</option>`).join('')}</select></label>
      <label class="text-xs text-gray-500">Срок<input id="ntDue" type="date" class="mt-1 w-full h-10 rounded-lg bg-gray-100 dark:bg-gray-800 px-2 text-sm text-gray-900 dark:text-gray-100" /></label>
    </div>
    <label class="flex items-center gap-2 text-sm"><input id="ntChat" type="checkbox" checked class="accent-blue-600" /> Написать в чат проекта</label>
    <p class="text-xs text-gray-500">Ответственный: <b>${esc(who)}</b>. Коллега в офисе — увидит сразу, нет — получит уведомление в Telegram и чат.</p>
    <button id="ntSave" type="submit" class="h-11 rounded-xl bg-blue-600 text-white font-semibold">Поставить задачу</button>
  </form>`);
  $('ntTitle').focus();
  $('ntForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const title = $('ntTitle').value.replace(/\s+/g, ' ').trim();
    if (!title) return;
    const btn = $('ntSave'); btn.disabled = true;
    try {
      const cardId = await createTask(uid, { title, description: $('ntDesc').value.trim(), columnId: $('ntCol').value, dueDate: $('ntDue').value || '' });
      if ($('ntChat').checked) postTaskToChat(uid, title).catch(() => {});
      closeSheet();
      if (DEMO) toast(`Задача для ${who} поставлена.`);
      else send({ t: 'task', to: uid, title, card: cardId });
    } catch (e) {
      btn.disabled = false;
      toast(e && e.code === 'permission-denied' ? 'Нет прав ставить задачи в этом проекте.' : 'Задача не сохранилась. Проверьте интернет.');
    }
  });
}

async function createTask(uid, t) {
  const col = ((S.board && S.board.columns) || []).find((c) => String(c.id) === String(t.columnId));
  const columnId = col ? col.id : t.columnId;
  const cardId = `card_${Date.now()}_${Math.random().toString(16).slice(2, 8)}`;
  const me = ((S.board || {}).users || {})[S.uid] || {};
  const order = (S.cards || []).filter((c) => String(c.columnId) === String(columnId)).length;
  const card = {
    title: t.title, description: t.description, tags: [`tag_user_${uid}`], dueDate: t.dueDate, priority: 'normal',
    author: { id: S.uid, name: me.name || S.name || 'Участник', avatar: me.avatar || null, customAvatar: me.customAvatar || null, badgeStatus: me.badgeStatus || 'none', badgeConfig: me.badgeConfig || null }, archived: false, columnId, order, comments: [], checklist: [],
    image: null, imageThumb: null, youtubeRaw: null, youtubeEmbed: null, storyPoints: null, createdAt: new Date().toISOString(), via: 'office',
  };
  if (DEMO) { S.cards = [...(S.cards || []), { id: cardId, ...card }]; drawScreen(); if (drawers) drawers.refresh('cards'); return cardId; }
  await db.collection('boards').doc(S.boardId).collection('cards').doc(cardId).set({ ...card, updatedAt: firebase.firestore.FieldValue.serverTimestamp() });
  return cardId;
}

async function postTaskToChat(uid, title) {
  if (DEMO || !S.boardId) return;
  const users = (S.board && S.board.users) || {};
  const u = users[S.uid] || {};
  const who = personName(uid);
  await db.collection('boards').doc(S.boardId).collection('chat').doc().set({
    text: `@${who} новая задача: «${title}»`,
    user: { id: S.uid, name: u.name || S.name || 'Участник', avatar: u.avatar || null, customAvatar: u.customAvatar || null, badgeStatus: u.badgeStatus || null, badgeConfig: u.badgeConfig || null },
    likes: [], clientTs: Date.now(), mentions: [uid],
    timestamp: firebase.firestore.FieldValue.serverTimestamp(),
  });
}

function openMessage(uid) {
  const p = S.people.get(uid);
  if (!p) return;
  openSheet(`Сообщение: ${p.name}`, `
    <textarea id="cityMsg" maxlength="500" rows="4" class="w-full rounded-xl bg-gray-100 dark:bg-gray-800 p-3 outline-none focus:ring-4 focus:ring-blue-500/20" placeholder="Текст сообщения"></textarea>
    <div class="mt-3 grid gap-2">
      <button id="cityMsgDm" type="button" class="city-act is-main"><span>Отправить в личные сообщения Blocko</span></button>
      <button id="cityMsgTg" type="button" class="city-act"><span>Срочно в Telegram</span></button>
    </div>
    <p class="mt-3 text-xs text-gray-500">Срочное уходит в Telegram коллеги, если он его подключил: одному человеку не чаще раза в час и не больше 10 в день от вас. Коллега может выключить такие сообщения.</p>`);
  const text = () => $('cityMsg').value.trim();
  $('cityMsg').focus();
  $('cityMsgDm').addEventListener('click', async () => {
    const t = text();
    if (!t) { toast('Напишите текст сообщения.'); return; }
    $('cityMsgDm').disabled = true;
    try { await sendDm(uid, t); closeSheet(); toast(`Сообщение для ${p.name} отправлено.`); } catch (e) {
      $('cityMsgDm').disabled = false;
      toast(e && e.code === 'permission-denied' ? 'Не отправилось: возможно, переписка заблокирована.' : 'Не отправилось. Проверьте интернет.');
    }
  });
  $('cityMsgTg').addEventListener('click', () => {
    const t = text();
    if (!t) { toast('Напишите текст сообщения.'); return; }
    S.pendingUrgent = p.name;
    send({ t: 'urgent', to: uid, text: t });
  });
}

// ---------- рабочий компьютер ----------
function openPc(url) {
  const f = $('pcFrame');
  const want = url || boardUrl();
  if (f.dataset.want !== want) { f.dataset.want = want; pcLoading(want); f.src = want; }
  const pc = $('cityPc');
  pc.classList.remove('hidden');
  pc.classList.remove('is-open');
  pcFly.shown = false;
  // есть подлёт — экран сразу на мониторе и растёт вместе с камерой (без подлёта — прежнее появление)
  S.atPc = true;
  const fly = !REDUCED && S.myDesk && S.myDesk.desk;
  pc.classList.toggle('is-flying', !!fly);
  if (fly) pcFlyFrame(S.myDesk.desk);
  $('cityPlace').classList.add('hidden'); $('cityPlaceMini').classList.add('hidden');
  pcTab(want);
}
function closePc() {
  if (!S.atPc && $('cityPc').classList.contains('hidden')) return;
  const pc = $('cityPc');
  pc.classList.remove('is-open');
  pcFly.shown = false;
  S.atPc = false;
  // обратный путь: экран уменьшается обратно в монитор вместе с камерой и прячется у героя
  if (!REDUCED && pcFly.w > 0 && S.myDesk && S.myDesk.desk) pc.classList.add('is-flying');
  else setTimeout(() => { if (!S.atPc) { pcFlyEnd(); pc.classList.add('hidden'); } }, 220);
  renderPlace(true);
}
/** Подсветка открытой программы на панели компьютера */
function pcTab(url) {
  const at = String(url || '').split('?')[0];
  document.querySelectorAll('#cityPc [data-pc-url]').forEach((b) => {
    const on = b.dataset.pcUrl === 'board' ? at === 'board.html' : b.dataset.pcUrl === at;
    b.classList.toggle('is-on', on);
  });
}
// страница на экране — со слегка прозрачным фоном: сквозь неё видно размытый офис (свой сайт, тот же адрес)
$('pcFrame').addEventListener('load', () => {
  if ($('pcFrame').getAttribute('src')) $('pcLoader').classList.add('is-done');
  try {
    const doc = $('pcFrame').contentDocument;
    if (!doc || doc.getElementById('inOfficeCss')) return;
    const st = doc.createElement('style');
    st.id = 'inOfficeCss';
    st.textContent = 'html,body{background:transparent!important}';
    (doc.head || doc.documentElement).appendChild(st);
    doc.documentElement.classList.add('in-office');
  } catch (e) { /* чужой сайт — как есть */ }
});
function pcGo(url) { $('pcFrame').dataset.want = url; pcLoading(url); $('pcFrame').src = url; pcTab(url); }
/** Заставка загрузки поверх экрана: пока страница не открылась (с подписью, что именно грузится) */
function pcLoading(url) {
  const at = String(url || '').split('?')[0];
  const what = at === 'board.html' ? 'Открываем доску…' : at === 'crm.html' ? 'Открываем CRM…' : at === 'index.html' ? 'Открываем кабинет…' : 'Загружаем…';
  $('pcLoaderText').textContent = tr(what);
  $('pcLoader').classList.remove('is-done');
}
$('pcClose').addEventListener('click', closePc);
function boardUrl() {
  if (DEMO) return 'index.html';
  return `board.html?b=${encodeURIComponent(S.boardId)}`;
}
$('pcBoard').addEventListener('click', () => pcGo(boardUrl()));
$('pcHome').addEventListener('click', () => pcGo('index.html'));
$('pcCrm').addEventListener('click', () => pcGo('crm.html'));
// календарь, заметки и закладки — окнами поверх экрана, как в офисе
for (const [id, win] of [['pcCal', 'calendar'], ['pcNotes', 'notes'], ['pcLinks', 'bookmarks']]) {
  $(id).addEventListener('click', () => { if (drawers) drawers.openWin(win); });
}
// фон вокруг экрана — размытый офис: нажали мимо экрана — встали из-за стола
$('cityPc').addEventListener('click', (e) => { if (e.target === $('cityPc')) closePc(); });
$('pcClaude').addEventListener('click', () => window.open('https://claude.ai/new', '_blank', 'noopener'));
$('pcFull').addEventListener('click', () => {
  let href = 'index.html';
  try { href = $('pcFrame').contentWindow.location.href; } catch (e) { /* другой сайт */ }
  location.href = href;
});

// ---------- подсказки ----------
let toastTimer = null;
function toast(text) {
  if (!text) return;
  const el = $('cityToast');
  el.textContent = text;
  el.classList.remove('hidden');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => el.classList.add('hidden'), 2600);
}

function gate(text, actions = []) {
  $('cityGateText').textContent = text;
  const box = $('cityGateActions');
  box.textContent = '';
  for (const [label, href, main] of actions) {
    const a = document.createElement('a');
    a.href = href;
    a.className = main ? 'h-11 rounded-xl bg-blue-600 text-white font-semibold flex items-center justify-center' : 'h-11 rounded-xl bg-gray-100 dark:bg-gray-800 font-semibold flex items-center justify-center';
    a.textContent = label;
    box.appendChild(a);
  }
  box.classList.toggle('hidden', !actions.length);
  $('cityGateBar').classList.toggle('hidden', !!actions.length);
  $('cityGateHint').classList.add('hidden');
  $('cityGate').classList.remove('hidden');
}

// ---------- проект ----------
function enterBoard(boardId, board, { up } = {}) {
  const wasUp = !!S.room;
  const goUp = up === undefined ? wasUp : !!up;
  if (wasUp) { S.room = null; S.level = 0; }
  S.boardId = boardId;
  S.board = board;
  try { localStorage.setItem('blocko_city_board', boardId); } catch (e) { /* ок */ }
  for (const p of S.people.values()) { scene.remove(p.mesh); if (p.ghost) scene.remove(p.ghost); }
  S.people.clear();
  S.presLoaded = false;
  const users = board.users || {};
  for (const uid of membersSorted()) {
    if (uid === S.uid) continue;
    personFor(uid, (users[uid] && users[uid].name) || 'Коллега');
  }
  // Каждый проект — свой этаж с названием проекта, по порядку на табло; свободных этажей нет
  S.tabs = Office.floorsOf(board);
  S.screenTab = 0;
  const bi = S.boards.findIndex((b) => b.id === boardId);
  if (bi >= 0) S.boards[bi] = { id: boardId, data: board };
  tower.setFloors(Office.towerFloors(S.boards, boardId));
  S.seats = GUEST && S.guest ? Office.seatsFor(typeof S.guest.editorsLimit === 'number' ? { editorsLimit: S.guest.editorsLimit } : null) : Office.seatsFor(null);
  buildOffice();
  watchScreen(true);
  if (goUp) goOffice(); else if (wasUp) goLobby();
  // Кнопка «Начать день» в офисе — для этого проекта (в демо её нет)
  if (WD && !DEMO) WD.bindBoard(boardId);
  if (!DEMO && games()) { gamesUi.close(); gamesUi.listen(); }
  loadSeats(board).then((n) => {
    if (S.boardId !== boardId) return;
    S.seatsKnown = !GUEST;
    if (n !== S.seats && !(GUEST && S.seatsFromRoom)) { S.seats = n; buildOffice(); }
    tellSeats();
  });
  if (!DEMO) {
    try {
      const list = JSON.parse(localStorage.getItem(BOARDS_KEY) || '[]').filter((x) => typeof x === 'string' && x !== boardId);
      localStorage.setItem(BOARDS_KEY, JSON.stringify([boardId, ...list].slice(0, 5)));
    } catch (e) { /* ок */ }
  }
  if (room.api) room.api.close();
  room.api = !LIVE ? demoRoom({ onMessage: onRoom }) : connectRoom({
    base: S.apiBase, boardId, getToken: () => (GUEST ? Promise.resolve(S.guestToken) : auth.currentUser.getIdToken()), onMessage: onRoom, onStatus: setNet,
  });
  if (!LIVE) setNet('on');
  makeVoice();
  room.api.open();
  if (!drawers) drawers = initDrawers({
    S, DEMO, esc, icons, toast, canvas, lookBy, peopleHtml, bindPeople, onlineCount, workingNow,
    db: () => (DEMO ? null : db),
    openBoard: () => openPc(),
    onNotes: (n) => { S.notes = n; paintWall(); },
    teamMeetsHtml, teamMeetsCount, bindMeets,
  });
  if (drawers) drawers.onBoard();
  loadCabinets();
  if (GUEST) { /* живых людей показывает комната */ } else if (DEMO) applyDemoPres(); else pollPresence();
}

async function apiBase() {
  try { const r = await fetch('api-endpoint.json', { cache: 'no-cache' }); const j = await r.json(); return /^https:\/\//.test(j.url || '') ? j.url.replace(/\/+$/, '') : ''; } catch (e) { return ''; }
}


async function startReal() {
  gate('Загружаю офис…');
  S.apiBase = await apiBase();
  auth.onAuthStateChanged(async (user) => {
    if (!user) { gate('Войдите в Blocko, чтобы открыть офис своей команды.', [['Войти в Blocko', 'index.html', true], ['Посмотреть демо', 'city.html?demo=1']]); return; }
    S.uid = user.uid;
    S.name = user.displayName || 'Вы';
    try {
      const snap = await db.collection('boards').where('members', 'array-contains', user.uid).get();
      S.boards = Office.sortBoards(snap.docs.map((d) => ({ id: d.id, data: d.data() })).filter((b) => !b.data.isLocal));
    } catch (e) { S.boards = []; }
    if (!S.boards.length) { gate('Офис появится, когда у вас будет проект с командой.', [['Открыть Blocko', 'index.html', true]]); return; }
    const want = params.get('board') || (() => { try { return localStorage.getItem('blocko_city_board'); } catch (e) { return null; } })();
    const b = S.boards.find((x) => x.id === want) || S.boards[0];
    const me = (b.data.users || {})[S.uid];
    if (me && me.name) S.name = me.name;
    spawnMe();
    S.boardId = b.id;
    enterBoard(b.id, b.data);
    $('cityGate').classList.add('hidden');
    maybeHelp();
  });
}

/** Демо: кто чем занят на этаже текущего проекта */
function applyDemoPres() {
  const pres = (S.demoPres || {})[S.boardId] || {};
  for (const [id, v] of Object.entries(pres)) { const p = S.people.get(id); if (p) p.pres = v; }
  S.presLoaded = true;
  if (drawers) drawers.refresh('people');
}

// ---------- гость по ссылке приглашения ----------
// Гость без аккаунта: настоящая онлайн-комната этажа (люди, голос, камеры, показ), но в кабинетах и за компьютерами —
// пример данных с пометкой «Пример». Данные проекта (задачи, чат, CRM) видят только сотрудники.
const GUEST_LANDING = 'office-start.html?from=guest';
const GUEST_NAME_KEY = 'blocko_guest_name';
async function guestJoinReq(name) {
  const res = await fetch(`${S.apiBase}/guest/join`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ data: { code: GUEST_CODE, name } }) });
  const body = await res.json().catch(() => null);
  if (body && body.result) return body.result;
  throw new Error((body && body.error && body.error.message) || 'Не получилось войти. Проверьте интернет и попробуйте ещё раз.');
}
async function startGuest() {
  gate('Загружаю офис…');
  S.apiBase = await apiBase();
  if (!S.apiBase) { gate('Сервер офиса не отвечает. Попробуйте открыть ссылку чуть позже.'); return; }
  let saved = '';
  try { saved = localStorage.getItem(GUEST_NAME_KEY) || ''; } catch (e) { /* ок */ }
  const box = $('cityGateActions');
  $('cityGateText').textContent = tr('Вас пригласили в офис. Как вас представить?');
  box.innerHTML = `<form id="guestForm" class="grid gap-2">
    <input id="guestName" maxlength="40" autocomplete="name" required class="h-11 rounded-xl bg-gray-100 dark:bg-gray-800 px-3 outline-none focus:ring-4 focus:ring-blue-500/20" placeholder="${esc(tr('Имя и компания'))}" value="${esc(saved)}" />
    <button type="submit" class="h-11 rounded-xl bg-blue-600 text-white font-semibold">${esc(tr('Войти в офис'))}</button>
    <p id="guestErr" class="text-sm text-red-600 hidden"></p>
    <p class="text-xs text-gray-500">${esc(tr('Без регистрации. Камера и микрофон включаются только вашей кнопкой.'))}</p>
  </form>`;
  box.classList.remove('hidden');
  $('cityGateBar').classList.add('hidden');
  $('cityGate').classList.remove('hidden');
  $('guestName').focus();
  $('guestForm').addEventListener('submit', async (ev) => {
    ev.preventDefault();
    const name = $('guestName').value.replace(/\s+/g, ' ').trim();
    if (!name) return;
    const btn = $('guestForm').querySelector('button');
    btn.disabled = true;
    try {
      const j = await guestJoinReq(name);
      try { localStorage.setItem(GUEST_NAME_KEY, name); } catch (e) { /* ок */ }
      enterAsGuest(j);
    } catch (e) {
      btn.disabled = false;
      $('guestErr').textContent = tr(e.message);
      $('guestErr').classList.remove('hidden');
      // ссылка закрыта или устарела: предложить свой офис
      if (!$('guestLand')) $('guestErr').insertAdjacentHTML('afterend', `<a id="guestLand" href="${GUEST_LANDING}" class="h-11 rounded-xl bg-gray-100 dark:bg-gray-800 font-semibold flex items-center justify-center">${esc(tr('Создать свой офис'))}</a>`);
    }
  });
}
function enterAsGuest(j) {
  S.guest = j;
  S.guestToken = j.token;
  // для лендинга «Создать свой офис»: в чьём офисе были
  try { localStorage.setItem('blocko_guest_visit', JSON.stringify({ title: j.title, host: j.host, at: Date.now() })); } catch (e) { /* ок */ }
  S.uid = j.uid;
  S.name = j.name;
  if (window.BlockoAPI && window.BlockoAPI.setGuest) window.BlockoAPI.setGuest(j.token);
  // этаж проекта, но с примером данных: задачи, колонки и план — для показа, не настоящие
  const users = { [j.uid]: { name: j.name }, [j.hostUid]: { name: j.host } };
  const board = {
    title: j.title, owner: j.hostUid, members: [j.hostUid, j.uid], users, guestView: true,
    spaces: [{ id: 'default', name: 'Главная' }, { id: 'mk', name: 'Маркетинг' }],
    columns: [{ id: 'todo', name: 'Сделать' }, { id: 'doing', name: 'В работе' }, { id: 'done', name: 'Готово' }, { id: 'mk1', name: 'Идеи', spaceId: 'mk' }, { id: 'mk2', name: 'Опубликовано', spaceId: 'mk' }],
    tags: [{ id: 'tg_design', name: 'Дизайн' }, { id: 'tg_sales', name: 'Продажи' }, { id: 'tg_mk', name: 'Маркетинг' }],
  };
  S.boards = [{ id: j.boardId, data: board }];
  spawnMe();
  S.boardId = j.boardId;
  enterBoard(j.boardId, board);
  goOffice(true);
  // куда идти: в переговорную, где обычно встречают гостей
  const r = S.office;
  if (r && r.plan && r.plan.meetingTable) {
    S.invite = { meet: true, pt: { x: r.x + r.plan.meetingTable.x, z: r.z + r.plan.meetingTable.z + 2.2 }, level: r.level, text: tr('Переговорная — здесь вас встретят'), until: Date.now() + 30 * 60 * 1000 };
  }
  $('cityDemo').textContent = tr('Гость · пример данных');
  $('cityDemo').title = tr('Задачи и данные в кабинетах — пример для показа. Данные проекта видят только сотрудники.');
  $('cityDemo').classList.remove('hidden');
  $('cityDemo').classList.add('flex');
  $('cityGuestCta').href = GUEST_LANDING;
  $('cityGuestCta').classList.remove('hidden');
  $('cityGuestCta').classList.add('flex');
  $('cityGate').classList.add('hidden');
  openGuestWelcome(j);
}
function openGuestWelcome(j) {
  const row = (icon, text) => `<li class="flex gap-3"><span class="flex-none w-9 h-9 rounded-xl bg-blue-50 dark:bg-blue-950/40 text-blue-600 flex items-center justify-center"><i data-lucide="${icon}" class="w-5 h-5"></i></span><span class="text-sm text-gray-600 dark:text-gray-300 pt-1.5">${text}</span></li>`;
  const walk = coarse ? tr('Джойстик слева внизу — идти, пальцем по экрану — осмотреться.') : tr('WASD или стрелки — идти, мышью — осмотреться.');
  openSheet(`${tr('Добро пожаловать в офис')} «${j.title}»`, `<div class="grid gap-4">
    <p class="text-sm">${esc(tr('Вас пригласил(а)'))} <b>${esc(j.host)}</b>. ${esc(tr('Куда идти, покажут стрелки на полу, как в навигаторе. Маршрут можно сменить кнопкой со стрелкой внизу.'))}</p>
    <ul class="grid gap-3">
      ${row('footprints', esc(walk))}
      ${row('mic', esc(tr('Микрофон — кнопка справа внизу, или держите V, пока говорите. В переговорной все слышат всех.')))}
      ${row('video', esc(tr('У экрана переговорной можно включить камеру или показать свой экран.')))}
      ${row('info', esc(tr('В кабинетах и на компьютерах — пример данных, чтобы показать, как работает Blocko Office. Настоящие данные проекта видят только сотрудники.')))}
    </ul>
    <div class="rounded-xl bg-blue-50 dark:bg-blue-950/40 p-3 text-sm">${esc(tr('Понравилось? Такой же офис можно сделать для своей команды — кнопка «Создать свой офис» вверху.'))}</div>
    <div class="grid sm:grid-cols-2 gap-2">
      <button type="button" id="guestGoHost" class="h-11 rounded-xl bg-blue-600 text-white font-semibold truncate px-3">${esc(tr('Идти к'))} ${esc(j.host)}</button>
      <button type="button" id="guestGo" class="h-11 rounded-xl border border-blue-600 text-blue-700 dark:text-blue-300 font-semibold">${esc(tr('В переговорную'))}</button>
    </div>
  </div>`);
  $('guestGo').addEventListener('click', () => { const t = routeTargets().find((x) => x.icon === 'users'); if (t) startRoute(t); else closeSheet(); });
  $('guestGoHost').addEventListener('click', () => { const t = routeTargets().find((x) => x.follow === j.hostUid); if (t) startRoute(t); else closeSheet(); });
}

// ---------- руководитель: пригласить гостя на этаж ----------
function guestBtnOn() { return LIVE && !GUEST && isBoss() && !!S.room && S.room === S.office && !S.atPc; }
function paintGuestBtn() {
  const b = $('cityGuestBtn');
  if (!b) return;
  const on = guestBtnOn();
  if (b.classList.contains('hidden') === !on) return;
  b.classList.toggle('hidden', !on);
  b.classList.toggle('flex', on);
}
function guestLink(code) {
  const u = new URL('city.html', location.href);
  u.search = `?guest=${encodeURIComponent(code)}`;
  return u.href;
}
function openGuestInvite() {
  if (!guestBtnOn()) return;
  openSheet('Пригласить гостя', `<div class="grid gap-3">
    <p class="text-sm text-gray-600 dark:text-gray-300">Клиент, партнёр или инвестор зайдёт на этот этаж по ссылке, без регистрации: услышит вас, увидит экран переговорной и зала, сможет включить камеру и показать свой экран.</p>
    <ul class="text-sm text-gray-600 dark:text-gray-300 grid gap-1 list-disc pl-5">
      <li>Задачи, чат и CRM проекта гостю не видны: в кабинетах и за компьютерами у него пример данных с пометкой «Пример».</li>
      <li>Ссылка работает 7 дней, один визит — до 12 часов.</li>
      <li>Гость увидит кнопку «Создать свой офис» — для своей команды.</li>
    </ul>
    <div id="giLinkBox" class="hidden grid gap-2">
      <input id="giLink" readonly class="h-11 rounded-xl bg-gray-100 dark:bg-gray-800 px-3 text-sm" />
      <div class="flex gap-2">
        <button type="button" id="giCopy" class="flex-1 h-11 rounded-xl bg-blue-600 text-white font-semibold">Скопировать ссылку</button>
        <button type="button" id="giShare" class="hidden flex-1 h-11 rounded-xl bg-gray-100 dark:bg-gray-800 font-semibold">Отправить</button>
      </div>
    </div>
    <button type="button" id="giMake" class="h-11 rounded-xl bg-blue-600 text-white font-semibold">Создать ссылку</button>
    <button type="button" id="giRevoke" class="h-10 rounded-xl text-sm text-red-600 hover:bg-red-50 dark:hover:bg-red-950/30">Закрыть все гостевые ссылки</button>
  </div>`);
  $('giMake').addEventListener('click', async () => {
    $('giMake').disabled = true;
    try {
      const r = await window.BlockoAPI.call('guestInvite', { boardId: S.boardId });
      const link = guestLink(r.code);
      $('giLink').value = link;
      $('giLinkBox').classList.remove('hidden');
      $('giMake').classList.add('hidden');
      if (navigator.share) $('giShare').classList.remove('hidden');
    } catch (e) {
      $('giMake').disabled = false;
      toast(e && e.message ? e.message : 'Ссылка не создалась. Попробуйте ещё раз.');
    }
  });
  $('giCopy').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText($('giLink').value); toast('Ссылка скопирована. Отправьте её гостю.'); } catch (e) { $('giLink').select(); toast('Выделите ссылку и скопируйте.'); }
  });
  $('giShare').addEventListener('click', () => {
    navigator.share({ title: (S.board && S.board.title) || 'Blocko Office', text: tr('Приглашаю в наш офис'), url: $('giLink').value }).catch(() => {});
  });
  $('giRevoke').addEventListener('click', async () => {
    if (!confirm(tr('Закрыть все гостевые ссылки? Гости, которые сейчас в офисе, больше не смогут войти снова.'))) return;
    try { await window.BlockoAPI.call('guestRevoke', { boardId: S.boardId }); toast('Все гостевые ссылки закрыты.'); closeSheet(); } catch (e) { toast(e && e.message ? e.message : 'Не получилось. Попробуйте ещё раз.'); }
  });
}
$('cityGuestBtn').addEventListener('click', openGuestInvite);

function startDemo() {
  // Для проверки демо из консоли: только в демо, без доступа к данным
  window.BlockoOfficeDemo = { cam, games, onRoom, openNewTask, joinMeet, openMeetPlan, S, tower, sitAt, closePc, goOffice, goLobby, rideTo, openFloors, teleport, renderPlace, buildOffice, drawers: () => drawers, openCabinetSetup, wallTap, paintWall, closeSheet, drawScreen, stepSlide };
  $('cityDemo').classList.remove('hidden');
  $('cityDemo').classList.add('flex');
  S.uid = 'me';
  const ruNames = ['Аня', 'Борис', 'Вика', 'Олег', 'Ира', 'Дима', 'Света'];
  const users = { me: { name: 'Вы' } };
  // sort — русское имя: переведённые имена шли бы по алфавиту иначе, и кабинеты в демо менялись бы от языка
  ruNames.forEach((n, i) => { users[`demo${i}`] = { name: window.blockoDemoName ? window.blockoDemoName(n) : n, sort: n }; });
  const board = {
    title: 'Демо-проект', owner: 'me', members: Object.keys(users), users,
    spaces: [{ id: 'default', name: 'Главная' }, { id: 'mk', name: 'Маркетинг' }],
    columns: [{ id: 'todo', name: 'Сделать' }, { id: 'doing', name: 'В работе' }, { id: 'done', name: 'Готово' }, { id: 'mk1', name: 'Идеи', spaceId: 'mk' }, { id: 'mk2', name: 'Опубликовано', spaceId: 'mk' }],
    tags: [{ id: 'tg_design', name: 'Дизайн' }, { id: 'tg_sales', name: 'Продажи' }, { id: 'tg_mk', name: 'Маркетинг' }],
    // на стене у директора — логотип Blocko, а не буквы проекта (картинки — только по https, на сайте так и есть)
    bossLogo: location.protocol === 'https:' ? new URL('/assets/icon-512.png', location.origin).href : '',
    weekPlan: { text: ['Запустить новый лендинг', 'Два созвона с клиентами в день', 'Нанять дизайнера', 'Отчёт для инвестора к пятнице'].map(tr).join('\n'), by: tr('Вы') },
  };
  // Ещё два проекта — свои этажи: видно табло и лифт между этажами
  const agency = {
    title: 'Агентство', owner: 'me', members: ['me', 'demo0', 'demo3'], users: { me: users.me, demo0: users.demo0, demo3: users.demo3 },
    spaces: [{ id: 'default', name: 'Клиенты' }], columns: [{ id: 'a1', name: 'Новые' }, { id: 'a2', name: 'В работе' }, { id: 'a3', name: 'Сдано' }],
  };
  const mine = { title: 'Личные дела', owner: 'me', members: ['me'], users: { me: users.me }, spaces: [{ id: 'default', name: 'Главная' }], columns: [{ id: 'p1', name: 'Сегодня' }, { id: 'p2', name: 'Готово' }] };
  S.boards = Office.sortBoards([{ id: 'demo', data: board }, { id: 'demo-agency', data: agency }, { id: 'demo-mine', data: mine }]);
  spawnMe();
  S.boardId = 'demo';
  enterBoard('demo', board);
  // Двое в работе, одна в кабинете у ресепшена, остальные не в работе — как будет с настоящими коллегами
  const far = Date.now() + 3600 * 1000;
  S.demoPres = {
    demo: { demo0: { lastActive: far, space: 'default', cardTitle: 'Сверстать лендинг' }, demo2: { lastActive: far, space: 'mk', cardTitle: 'Пост в Telegram' }, demo4: { lkAt: far } },
    'demo-agency': { demo3: { lastActive: far, space: 'default', cardTitle: 'Бриф для клиента' } },
  };
  applyDemoPres();
  // Чтобы было видно приход и уход: Борис приходит через 6 секунд, Вика уходит через 40
  const later = (uid, v) => { S.demoPres.demo[uid] = v; if (S.boardId === 'demo') { const p = S.people.get(uid); if (p) p.pres = v; } };
  setTimeout(() => later('demo1', { lastActive: Date.now() + 3600 * 1000, space: 'default', cardTitle: 'Созвон с клиентом' }), 6000);
  setTimeout(() => later('demo2', {}), 40000);
  $('cityGate').classList.add('hidden');
  maybeHelp();
  toast('Демо: Борис скоро придёт в офис.');
}

// ---------- первые шаги: как ходить и куда идти ----------
const HELP_KEY = 'blocko_office_help_seen';
const STEPS_KEY = 'blocko_office_steps';
const steps = (() => { try { return JSON.parse(localStorage.getItem(STEPS_KEY) || '{}') || {}; } catch (e) { return {}; } })();
function stepDone(k) {
  if (steps[k]) return;
  steps[k] = true;
  try { localStorage.setItem(STEPS_KEY, JSON.stringify(steps)); } catch (e) { /* ок */ }
}

function showHelp() {
  const key = (k) => `<span class="city-help-key">${k}</span>`;
  const rows = coarse
    ? [['<i data-lucide="joystick" class="w-5 h-5 text-blue-600"></i>', 'Джойстик слева внизу — идти'],
      ['<i data-lucide="hand" class="w-5 h-5 text-blue-600"></i>', 'Ведите пальцем по экрану — осмотреться, двумя пальцами — ближе или дальше'],
      ['<i data-lucide="mouse-pointer-click" class="w-5 h-5 text-blue-600"></i>', 'Подойдите к ресепшену, лифту или столу — внизу появится кнопка действия'],
      ['<i data-lucide="mic" class="w-5 h-5 text-blue-600"></i>', 'Кнопка микрофона справа внизу: вас слышат те, кто рядом']]
    : [[`${key('W')}${key('A')}${key('S')}${key('D')}`, 'или стрелки — идти'],
      [key('Shift'), 'зажмите вместе со стрелкой — бегом'],
      [key('Мышь'), 'зажмите и ведите — осмотреться, колесо — ближе или дальше'],
      [key('E'), 'действие рядом: вызвать лифт, сесть за компьютер'],
      [key('Esc'), 'спрятать подсказку у места, ещё раз — вернуть'],
      [key('C'), 'камера от 3-го или от 1-го лица'],
      [key('V'), 'держите и говорите: слышат те, кто рядом'],
      [`${key('1')}–${key('5')}`, 'шторки: чат, онлайн, задачи команды, мои задачи, встречи'],
      [`${key('N')}${key('B')}${key('K')}${key('P')}`, 'заметки, закладки, календарь, слайды'],
      [key('Пробел'), 'спрятать всё и курсор, ещё раз — вернуть']];
  $('cityHelpKeys').innerHTML = rows.map(([k, t]) => `<li class="flex items-center gap-3"><span class="shrink-0 flex gap-1 min-w-[6.5rem]">${k}</span><span class="text-gray-600 dark:text-gray-300">${t}</span></li>`).join('');
  $('cityHelp').classList.remove('hidden');
  icons();
  $('cityHelpOk').focus();
}
function closeHelp() {
  $('cityHelp').classList.add('hidden');
  try { localStorage.setItem(HELP_KEY, '1'); } catch (e) { /* ок */ }
  canvas.focus();
}
$('cityHelpOk').addEventListener('click', closeHelp);
$('cityHelp').addEventListener('click', (e) => { if (e.target === $('cityHelp')) closeHelp(); });
$('cityHelpBtn').addEventListener('click', showHelp);
$('cityHelpSound').addEventListener('click', openSoundCheck);
$('cityHelpTour').addEventListener('click', () => {
  if (!S.office || S.room !== S.office) { closeHelp(); toast(tr('Экскурсия начнётся на этаже офиса: поднимитесь на лифте.')); try { localStorage.removeItem(TOUR_KEY); } catch (e) { /* ок */ } return; }
  startTour();
});
$('cityAudioUnlock').addEventListener('click', () => { if (voice) voice.resume(); });
// ---------- экскурсия при первом входе: камера облетает этаж, под каждым местом — короткая карточка ----------
const TOUR_KEY = 'blocko_office_tour';
const TOUR = { on: false, i: 0, list: [], w: 0, t: 1, from: null, to: null, focus: new THREE.Vector3(), basePos: new THREE.Vector3(), baseAt: new THREE.Vector3() };
const tourV = { p: new THREE.Vector3(), a: new THREE.Vector3(), q: new THREE.Vector3() };
const tourSeen = () => { try { return localStorage.getItem(TOUR_KEY) === '1'; } catch (e) { return true; } };
/** Места экскурсии в координатах этажа: на что смотреть (at), откуда (cam), куда вести стрелками (walk) */
function tourStops() {
  const r = S.office;
  if (!r || !r.plan) return [];
  const P = r.plan, mid = (b) => ({ x: (b.x1 + b.x2) / 2, z: (b.z1 + b.z2) / 2 });
  const list = [];
  const mine = GUEST ? -1 : myCab();
  const d = mine >= 0 ? P.desks[mine] : null;
  if (d) {
    const c = mid({ x1: -P.W / 2, x2: P.W / 2, z1: -P.D / 2, z2: P.D / 2 });
    const vx = c.x - d.dx, vz = c.z - d.dz, n = Math.hypot(vx, vz) || 1;
    list.push({ icon: 'door-open', title: mine === 0 ? 'Ваш кабинет директора' : 'Ваш кабинет',
      text: 'Табличка с вашим именем светится зелёным. Сядьте за компьютер — клавиша E или кнопка внизу — и откроется ваша доска. Кабинет можно обустроить: свет, стены, картина.',
      at: { x: d.dx, y: 0.9, z: d.dz }, cam: { x: d.dx + vx / n * 3.4, y: 6.2, z: d.dz + vz / n * 3.4 }, walk: P.desks[mine].seat });
  }
  const sx = P.screenX, bz = P.backWall.z;
  list.push({ icon: 'monitor', title: 'Большой экран проекта', text: 'Задачи команды по колонкам — видно, что в работе. Подойдите ближе, чтобы открыть доску.',
    at: { x: sx, y: 2.0, z: bz }, cam: { x: sx + 1.5, y: 2.6, z: bz + 7.5 }, walk: { x: sx, z: bz + 2.2 } });
  const tw = P.teamWall, tx = (tw.x1 + tw.x2) / 2;
  list.push({ icon: 'users', title: 'Стена команды', text: 'Кто на месте, кто на созвоне, у кого срочные задачи. Отсюда же — встречи и кто сейчас онлайн.',
    at: { x: tx, y: 2.0, z: tw.z }, cam: { x: tx, y: 3.4, z: tw.z - 6.5 }, walk: { x: tx, z: tw.z - 2.2 } });
  const mt = P.meetingTable, m = P.meeting;
  list.push({ icon: 'video', title: 'Переговорная', text: 'Здесь все слышат всех. У экрана можно включить камеру или показать свой экран, записать встречу — с согласия всех.',
    at: { x: mt.x, y: 0.9, z: m.z1 + 1 }, zoneAt: mt, cam: { x: mt.x + 3, y: 3.4, z: m.z2 - 0.6 }, walk: { x: mt.x + 2.2, z: mt.z } });
  const h = P.hall, hc = mid(h);
  list.push({ icon: 'presentation', title: 'Зал презентаций', text: 'Для планёрок и выступлений: сцена, большой экран и кресла для всей команды.',
    at: { x: P.hallScreen.x, y: 1.6, z: P.hallScreen.z }, zoneAt: hc, cam: { x: hc.x + 2, y: 3.6, z: 2 * hc.z - P.hallScreen.z + (P.hallScreen.z > hc.z ? 0.8 : -0.8) }, walk: { x: hc.x, z: P.doors.hall.z2 + 2 } });
  const ch = P.chill, cc = mid(ch);
  list.push({ icon: 'sofa', title: 'Чилл-зона', text: 'Диваны, экран с YouTube и музыка. За игровыми столиками — шахматы и другие игры вдвоём или с ИИ.',
    at: { x: cc.x - 1, y: 0.6, z: ch.z1 + 3 }, cam: { x: ch.x2 - 0.5, y: 3.4, z: ch.z1 + 13 }, walk: cc });
  if (P.plasma && mine !== 0) {
    const pl = P.plasma;
    list.push({ icon: 'tv', title: 'Кабинет руководителя', text: 'Плазма с итогами проекта. Постучите в дверь, если нужно поговорить.',
      at: { x: pl.x, y: 1.6, z: pl.z }, cam: { x: pl.x + 1.2, y: 2.4, z: pl.z - 6 }, walk: pl.spot });
  }
  const e = { x: r.elevator.x - r.x, z: r.elevator.z - r.z };
  list.push({ icon: 'arrow-up-down', title: 'Лифт', text: 'Лобби и этажи других проектов: у каждого проекта свой этаж.',
    at: { x: e.x, y: 1.4, z: e.z }, cam: { x: e.x + 5, y: 3.2, z: e.z + 4 }, walk: e });
  return list;
}
/** Порядок как у навигатора: каждый раз — ближайшее место по проходам от предыдущего, начиная с героя */
function tourOrder(list) {
  const r = S.office;
  const graph = Office.navGraph(r.plan);
  const len = (a, b) => { try { const pts = Office.navRoute(r.plan, a, b, graph); let L = 0; for (let k = 1; k < pts.length; k++) L += Math.hypot(pts[k].x - pts[k - 1].x, pts[k].z - pts[k - 1].z); return L || Math.hypot(a.x - b.x, a.z - b.z); } catch (e) { return Math.hypot(a.x - b.x, a.z - b.z); } };
  let at = { x: S.pos.x - r.x, z: S.pos.z - r.z };
  const rest = list.slice(), out = [];
  if (rest[0] && rest[0].icon === 'door-open') out.push(rest.shift()); // свой кабинет — первым
  if (out.length) at = out[0].walk;
  while (rest.length) {
    let bi = 0, bl = Infinity;
    rest.forEach((x, k) => { const L = len(at, x.walk); if (L < bl) { bl = L; bi = k; } });
    const x = rest.splice(bi, 1)[0];
    out.push(x); at = x.walk;
  }
  return out;
}
function startTour() {
  const r = S.office;
  if (!r || !r.plan || S.room !== r || TOUR.on) return;
  if (S.atPc) closePc();
  closeSheet();
  if (!$('cityHelp').classList.contains('hidden')) closeHelp();
  const stops = tourOrder(tourStops());
  const W = r.plan.W, D = r.plan.D;
  // начало и конец: этаж сверху, потом — снова к герою
  const intro = { icon: 'building-2', title: `${tr('Добро пожаловать в офис')} «${officeName()}»`, text: 'Минута — и покажем, что где. Стрелками на полу проведём к любому месту.',
    at: { x: 0, y: 0, z: -2 }, cam: { x: W / 2 - 4, y: 17, z: D / 2 + 6 }, intro: true };
  const me = { x: S.pos.x - r.x, z: S.pos.z - r.z };
  const outro = { icon: 'sparkles', title: 'Готово! Это вы', text: 'Шапка сверху: чат, кто онлайн, задачи и встречи. Кнопка со стрелкой внизу строит маршрут, «?» — подсказка по клавишам.',
    at: { x: me.x, y: 1.4, z: me.z }, cam: { x: me.x + 3.2, y: 3.4, z: me.z + 4.4 }, outro: true, walk: stops[0] && stops[0].icon === 'door-open' ? stops[0].walk : null };
  TOUR.list = [intro, ...stops, outro];
  TOUR.on = true; TOUR.i = -1;
  S.invite = null;
  tourGo(0);
  stepDone('tour');
}
function tourPose(st) {
  const r = S.office;
  return { pos: new THREE.Vector3(r.x + st.cam.x, r.y + st.cam.y, r.z + st.cam.z), at: new THREE.Vector3(r.x + st.at.x, r.y + st.at.y, r.z + st.at.z) };
}
function tourGo(i) {
  if (i >= TOUR.list.length) { endTour(); return; }
  const cur = new THREE.Vector3(); camera.getWorldDirection(cur);
  TOUR.from = TOUR.i < 0 ? { pos: camera.position.clone(), at: camera.position.clone().addScaledVector(cur, 6) } : tourPose(TOUR.list[TOUR.i]);
  TOUR.i = i;
  TOUR.to = tourPose(TOUR.list[i]);
  TOUR.t = REDUCED ? 1 : 0;
  TOUR.focus.copy(TOUR.to.at);
  // показать комнату целиком, а не её силуэт: обычно видна только зона героя
  const r = S.office, st = TOUR.list[i];
  if (r && r.setZone) { const zp = st.zoneAt || st.at; r.setZone(st.intro || st.outro ? '' : r.zoneOf(r.x + zp.x, r.z + zp.z)); }
  $('cityPlace').style.visibility = 'hidden';
  paintTour();
}
function endTour(walk) {
  if (!TOUR.on) return;
  TOUR.on = false;
  $('cityTour').classList.add('hidden');
  $('cityPlace').style.visibility = '';
  S.zone = null; // зона героя вернётся на следующем кадре
  try { localStorage.setItem(TOUR_KEY, '1'); } catch (e) { /* ок */ }
  const r = S.office;
  if (walk && r) {
    S.invite = { pt: { x: r.x + walk.x, z: r.z + walk.z }, home: { x: r.x + walk.x, z: r.z + walk.z }, level: r.level, text: tr('Идите по стрелкам на полу'), until: Date.now() + 30 * 60000 };
    toast(tr('Идите по стрелкам на полу'));
  }
  canvas.focus();
}
function paintTour() {
  const st = TOUR.list[TOUR.i], n = TOUR.list.length;
  const last = TOUR.i === n - 1;
  const dots = TOUR.list.map((x, k) => `<span class="h-1.5 rounded-full transition-all ${k === TOUR.i ? 'w-5 bg-white' : 'w-1.5 bg-white/40'}"></span>`).join('');
  const walk = st.walk && !st.intro;
  $('cityTour').innerHTML = `
    <div class="flex items-start gap-3">
      <span class="flex-none w-10 h-10 rounded-xl bg-blue-500/90 text-white flex items-center justify-center shadow-lg shadow-blue-600/40"><i data-lucide="${st.icon}" class="w-5 h-5"></i></span>
      <div class="min-w-0 flex-1">
        <div class="font-semibold text-[15px] leading-tight">${esc(tr(st.title))}</div>
        <p class="mt-1.5 text-sm text-white/80 leading-snug">${esc(tr(st.text))}</p>
      </div>
      <button type="button" data-tour="skip" class="flex-none -mr-1 -mt-1 w-8 h-8 rounded-lg text-white/70 hover:text-white hover:bg-white/10 flex items-center justify-center" title="${esc(tr('Пропустить экскурсию'))}" aria-label="${esc(tr('Пропустить экскурсию'))}"><i data-lucide="x" class="w-4 h-4"></i></button>
    </div>
    <div class="mt-3.5 flex items-center gap-2">
      <div class="flex items-center gap-1 mr-auto" aria-label="${TOUR.i + 1} / ${n}">${dots}</div>
      ${walk ? `<button type="button" data-tour="walk" class="whitespace-nowrap h-9 px-3 rounded-xl bg-white/10 hover:bg-white/20 text-sm font-semibold flex items-center gap-1.5"><i data-lucide="navigation" class="w-4 h-4"></i>${esc(tr(last ? 'В мой кабинет' : 'Идти сюда'))}</button>` : ''}
      <button type="button" data-tour="next" class="whitespace-nowrap h-9 px-4 rounded-xl bg-blue-600 hover:bg-blue-500 text-sm font-semibold">${esc(tr(last ? 'Начать работу' : 'Продолжить'))}</button>
    </div>`;
  $('cityTour').classList.remove('hidden');
  $('cityTour').style.opacity = '0';
  icons();
  $('cityTour').querySelector('[data-tour="next"]').focus({ preventScroll: true });
}
$('cityTour').addEventListener('click', (e) => {
  const b = e.target.closest('[data-tour]');
  if (!b) return;
  const st = TOUR.list[TOUR.i];
  if (b.dataset.tour === 'next') tourGo(TOUR.i + 1);
  else if (b.dataset.tour === 'walk') endTour(st.walk);
  else endTour();
});
addEventListener('keydown', (e) => {
  if (!TOUR.on) return;
  if (e.code === 'Escape') { endTour(); e.preventDefault(); e.stopImmediatePropagation(); return; }
  if (e.code === 'Enter' || e.code === 'ArrowRight' || e.code === 'Space') { if (TOUR.t >= 1) tourGo(TOUR.i + 1); e.preventDefault(); e.stopImmediatePropagation(); return; }
  if (/^(Key[WASDEC]|Arrow)/.test(e.code)) { e.preventDefault(); e.stopImmediatePropagation(); }
}, true);
const easeTour = (k) => k * k * (3 - 2 * k);
/** Камера экскурсии поверх обычной: плавно уходит к месту, дугой над этажом, и так же возвращается к герою */
function tourCam() {
  // по часам, а не по кадрам: на слабом устройстве пролёт не растягивается
  const nowP = performance.now(), dt = Math.min(0.25, (nowP - (TOUR.last || nowP)) / 1000);
  TOUR.last = nowP;
  const want = TOUR.on ? 1 : 0;
  if (want === 0 && TOUR.w <= 0) return;
  TOUR.w += Math.sign(want - TOUR.w) * Math.min(Math.abs(want - TOUR.w), REDUCED ? 1 : dt / 0.9);
  if (!TOUR.to) return;
  if (TOUR.t < 1) TOUR.t = Math.min(1, TOUR.t + dt / 1.7);
  const k = easeTour(TOUR.t);
  tourV.p.lerpVectors(TOUR.from.pos, TOUR.to.pos, k);
  tourV.p.y += Math.sin(Math.PI * k) * Math.min(4, TOUR.from.pos.distanceTo(TOUR.to.pos) * 0.15); // дуга: пролёт над стенами
  tourV.a.lerpVectors(TOUR.from.at, TOUR.to.at, k);
  const w = easeTour(TOUR.w);
  camera.getWorldDirection(tourV.q);
  TOUR.basePos.copy(camera.position); TOUR.baseAt.copy(camera.position).addScaledVector(tourV.q, 6);
  camera.position.lerpVectors(TOUR.basePos, tourV.p, w);
  camera.lookAt(TOUR.baseAt.lerp(tourV.a, w));
  // карточка — под местом, на которое смотрим; появляется, когда камера долетела
  const card = $('cityTour');
  if (!TOUR.on) return;
  const vw = innerWidth, vh = innerHeight, cw = card.offsetWidth, chh = card.offsetHeight, bot = coarse ? 150 : 84; // снизу — кнопки и панель
  tourV.q.copy(TOUR.focus).project(camera);
  let x = (tourV.q.x + 1) / 2 * vw - cw / 2, y = (1 - tourV.q.y) / 2 * vh + 28;
  if (TOUR.list[TOUR.i].intro || tourV.q.z > 1) { x = (vw - cw) / 2; y = vh - chh - bot - 12; }
  if (y + chh > vh - bot) y = Math.max(72, (1 - tourV.q.y) / 2 * vh - chh - 28);
  x = Math.max(12, Math.min(vw - cw - 12, x)); y = Math.max(72, Math.min(vh - chh - bot, y));
  card.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
  card.style.opacity = String(Math.max(0, (TOUR.t - 0.75) / 0.25) * Math.min(1, TOUR.w * 1.5));
}
/** Первый раз на этаже: после подсказки по клавишам сама начинается экскурсия */
function maybeTour() {
  if (TOUR.on || GUEST || tourSeen() || !S.office || S.room !== S.office || S.atPc || S.editing || S.sitting) return;
  if (!$('cityHelp').classList.contains('hidden') || ($('citySheet') && !$('citySheet').classList.contains('hidden'))) return;
  startTour();
}
function maybeHelp() {
  let seen = false;
  try { seen = localStorage.getItem(HELP_KEY) === '1'; } catch (e) { /* ок */ }
  if (!seen) showHelp();
}

// Метка цели: кольцо на полу и стрелка над ним, пока человек не освоился
const beacon = new THREE.Group();
{
  const ring = new THREE.Mesh(new THREE.RingGeometry(0.55, 0.78, 40), new THREE.MeshBasicMaterial({ color: 0x3b82f6, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide }));
  ring.rotation.x = -Math.PI / 2; ring.position.y = 0.06; ring.renderOrder = 3;
  const arrow = new THREE.Mesh(new THREE.ConeGeometry(0.26, 0.55, 20), new THREE.MeshStandardMaterial({ color: 0x3b82f6, emissive: 0x2563eb, emissiveIntensity: 0.8, roughness: 0.4 }));
  arrow.rotation.x = Math.PI; arrow.position.y = 2.9;
  beacon.add(ring, arrow);
  beacon.userData = { ring, arrow };
  beacon.visible = false;
  scene.add(beacon);
}

// ---------- GPS: стрелки на полу от вас до цели по проходам этажа ----------
const GPS = { mesh: null, graph: null, plan: null, key: '', pts: null, at: 0, from: null, grid: null, gridRoom: null, gridAt: 0 };
{
  const sh = new THREE.Shape();
  sh.moveTo(-0.18, 0.2); sh.lineTo(0.06, 0.2); sh.lineTo(0.3, 0); sh.lineTo(0.06, -0.2); sh.lineTo(-0.18, -0.2); sh.lineTo(0.06, 0); sh.closePath();
  const geo = new THREE.ShapeGeometry(sh); geo.rotateX(-Math.PI / 2);
  GPS.mesh = new THREE.InstancedMesh(geo, new THREE.MeshBasicMaterial({ color: 0x22d3ee, transparent: true, opacity: 0.9, depthWrite: false, side: THREE.DoubleSide }), 220);
  GPS.mesh.frustumCulled = false; GPS.mesh.renderOrder = 4; GPS.mesh.visible = false;
  scene.add(GPS.mesh);
}
const gpsM4 = new THREE.Matrix4(), gpsQ = new THREE.Quaternion(), gpsY = new THREE.Vector3(0, 1, 0), gpsV = new THREE.Vector3(), gpsS = new THREE.Vector3(1, 1, 1);
/**
 * Карта этажа для GPS — из того, что сейчас стоит на этаже: стены, стекло, столы, кабинеты (офис перестроили — карта новая).
 * Двери кабинетов — проход. Обновляется раз в 3 секунды: офис могли перестроить.
 */
function gpsGrid(r) {
  const now = performance.now();
  if (GPS.gridRoom === r && GPS.grid && now - GPS.gridAt < 3000) return GPS.grid;
  const hard = (r.navHard || []).filter((w) => !w.door && !(w.lock && w.off)); // дверь кабинета — проход (закрыта — GPS доведёт до неё, можно постучать)
  GPS.grid = Office.navGrid({ x1: r.x - r.W / 2, z1: r.z - r.D / 2, x2: r.x + r.W / 2, z2: r.z + r.D / 2, hard, soft: r.navSoft || [], cell: r.W * r.D > 1500 ? 0.25 : 0.2 });
  GPS.gridRoom = r; GPS.gridAt = now;
  return GPS.grid;
}
function gpsPath(g) {
  const r = S.office;
  if (r && S.room === r && g.level === S.level && r.plan) {
    // путь по живой карте: обходит стены, мебель и кресла; цель внутри мебели — ближайшее место рядом
    if (r.navHard && Office.navGrid) {
      const pts = Office.gridRoute(gpsGrid(r), { x: S.pos.x, z: S.pos.z }, g.pt, { zone: (p) => r.zoneOf(p.x, p.z) });
      if (pts && pts.length > 1) return pts;
    }
    if (GPS.plan !== r.plan) { GPS.plan = r.plan; GPS.graph = Office.navGraph(r.plan); }
    return Office.navRoute(r.plan, { x: S.pos.x - r.x, z: S.pos.z - r.z }, { x: g.pt.x - r.x, z: g.pt.z - r.z }, GPS.graph).map((q) => ({ x: q.x + r.x, z: q.z + r.z }));
  }
  if (g.level === S.level) return [{ x: S.pos.x, z: S.pos.z }, g.pt];
  return null;
}
function updateGps(t, g) {
  const m = GPS.mesh;
  if (!g || S.atPc) { m.visible = false; return; }
  const now = performance.now();
  const key = `${g.pt.x.toFixed(1)},${g.pt.z.toFixed(1)},${g.level},${S.level}`;
  // пересчёт: цель другая, вы отошли от пути больше чем на 0,7 м или прошло полторы секунды (двери, люди, мебель)
  const moved = !GPS.from || Math.hypot(S.pos.x - GPS.from.x, S.pos.z - GPS.from.z) > 0.7;
  if (!GPS.pts || now - GPS.at > 1500 || ((key !== GPS.key || moved) && now - GPS.at > 400)) { GPS.key = key; GPS.at = now; GPS.from = { x: S.pos.x, z: S.pos.z }; GPS.pts = gpsPath(g); }
  // между пересчётами путь начинается от вас, а не от места прошлого расчёта
  if (GPS.pts && GPS.pts.length > 1) GPS.pts[0] = { x: S.pos.x, z: S.pos.z };
  const pts = GPS.pts;
  if (!pts || pts.length < 2) { m.visible = false; return; }
  const y = floorAt(S.level) + 0.05;
  const step = 0.9, phase = (t * 1.1) % step;
  let n = 0, walked = 0;
  const total = pts.reduce((a, q, k) => (k ? a + Math.hypot(q.x - pts[k - 1].x, q.z - pts[k - 1].z) : 0), 0);
  for (let k = 1; k < pts.length && n < 220; k++) {
    const a = pts[k - 1], b = pts[k], len = Math.hypot(b.x - a.x, b.z - a.z);
    if (len < 1e-3) continue;
    gpsQ.setFromAxisAngle(gpsY, Math.atan2(-(b.z - a.z), b.x - a.x));
    // первая стрелка — в метре от вас, последние полметра до цели свободны
    let d = Math.ceil((walked + 0.0001 - phase) / step) * step + phase - walked;
    for (; d < len && n < 220; d += step) {
      const along = walked + d;
      if (along < 0.9 || along > total - 0.6) continue;
      gpsV.set(a.x + (b.x - a.x) * (d / len), y, a.z + (b.z - a.z) * (d / len));
      m.setMatrixAt(n++, gpsM4.compose(gpsV, gpsQ, gpsS));
    }
    walked += len;
  }
  m.count = n; m.instanceMatrix.needsUpdate = true; m.visible = n > 0;
}

/** Куда идти: переговорная, зал, чилл-зона, директор, свой кабинет, коллеги — маршрут стрелками на полу */
function routeTargets() {
  const r = S.office;
  if (!r || !r.plan) return [];
  const P = r.plan, at = (x, z) => ({ x: r.x + x, z: r.z + z });
  const list = [];
  if (GUEST && S.guest) {
    const hu = S.guest.hostUid, hc = S.cabOf && S.cabOf.has(hu) ? S.cabOf.get(hu) : 0;
    list.push({ icon: 'user-round', label: `${tr('К пригласившему')}: ${S.guest.host}`, follow: hu, pt: r.desks[hc] ? r.desks[hc].seat : at(P.cabins[0].rect.x1 + 2, P.cabins[0].cz), text: `${tr('Идём к')} ${S.guest.host}` });
  }
  list.push({ icon: 'users', label: tr('Переговорная'), pt: at(P.meetingTable.x + 2.2, P.meetingTable.z), text: tr('Маршрут в переговорную') });
  list.push({ icon: 'presentation', label: tr('Зал презентаций'), pt: at((P.hall.x1 + P.hall.x2) / 2, P.doors.hall.z2 + 2), text: tr('Маршрут в зал презентаций') });
  list.push({ icon: 'coffee', label: tr('Чилл-зона'), pt: at((P.chill.x1 + P.chill.x2) / 2, (P.chill.z1 + P.chill.z2) / 2), text: tr('Маршрут в чилл-зону') });
  list.push({ icon: 'monitor', label: tr('Большой экран проекта'), pt: r.screenSpot, text: tr('Маршрут к большому экрану') });
  if (!GUEST) {
    const mine = myCab();
    if (mine >= 0 && r.desks[mine]) list.push({ icon: 'door-open', label: tr('Мой кабинет'), pt: r.desks[mine].seat, text: tr('Маршрут в ваш кабинет') });
    for (const uid of membersSorted()) {
      if (uid === S.uid || !S.cabOf || !S.cabOf.has(uid)) continue;
      const i = S.cabOf.get(uid), nm = personName(uid);
      const no = i === 0 ? tr('Директор') : tr('Кабинет {0}').replace('{0}', String(P.cabins[i] ? P.cabins[i].no : i));
      list.push({ icon: 'user-round', label: `${nm} · ${no}`, follow: uid, pt: r.desks[i] ? r.desks[i].seat : null, text: `${tr('Идём к')} ${nm}` });
    }
  }
  return list.filter((x) => x.pt);
}
function startRoute(tg) {
  const r = S.office;
  if (!r) return;
  S.invite = { pt: tg.pt, home: tg.pt, follow: tg.follow || null, level: r.level, text: tg.text, until: Date.now() + 30 * 60000 };
  closeSheet();
  toast(tr('Идите по стрелкам на полу'));
}
function openRouteMenu() {
  const list = routeTargets();
  if (!list.length) { toast(tr('Маршрут строится на этаже офиса')); return; }
  openSheet(tr('Куда идти'), `<div class="grid gap-2">
    ${list.map((x, k) => `<button type="button" data-route="${k}" class="flex items-center gap-3 rounded-xl px-3 h-12 text-left bg-gray-100 dark:bg-gray-800 hover:bg-gray-200 dark:hover:bg-gray-700"><i data-lucide="${x.icon}" class="w-5 h-5 text-blue-600"></i><span class="flex-1 truncate font-semibold">${esc(x.label)}</span><i data-lucide="navigation" class="w-4 h-4 opacity-50"></i></button>`).join('')}
    ${S.invite ? `<button type="button" id="routeOff" class="h-11 rounded-xl border border-gray-200 dark:border-gray-700 font-semibold">${esc(tr('Убрать маршрут'))}</button>` : ''}
  </div>`);
  document.querySelectorAll('[data-route]').forEach((b) => b.addEventListener('click', () => startRoute(list[Number(b.dataset.route)])));
  const off = $('routeOff');
  if (off) off.addEventListener('click', () => { S.invite = null; closeSheet(); });
}
$('cityRoute').addEventListener('click', openRouteMenu);
$('cityGoalX').addEventListener('click', (e) => { e.stopPropagation(); S.invite = null; });
function paintRouteBtn() {
  const on = !!S.room && S.room === S.office && !S.atPc;
  const b = $('cityRoute');
  if (b.classList.contains('hidden') === !on) return;
  b.classList.toggle('hidden', !on);
}

/** Следующий шаг новичка: ресепшен → офис → свободный стол. Освоился — подсказок больше нет */
function goalNow() {
  const inv = S.invite;
  if (inv && inv.follow) {
    // идём к человеку: пока он на этаже — к нему самому, иначе к его кабинету
    const pp = S.people.get(inv.follow), r = S.office;
    if (pp && pp.mesh.visible && r && Math.abs(pp.mesh.position.y - r.y) < 1) inv.pt = { x: pp.mesh.position.x, z: pp.mesh.position.z };
    else if (inv.home) inv.pt = inv.home;
  }
  if (inv && S.me && !S.atPc) {
    if (Date.now() > inv.until) S.invite = null;
    else if (S.room === S.office && S.level === inv.level) {
      if (Math.hypot(S.pos.x - inv.pt.x, S.pos.z - inv.pt.z) < 2.2) S.invite = null;
      else return inv;
    } else return { pt: S.room ? S.room.elevator : tower.elevator, level: S.level, text: `${inv.text}: сначала на лифте в офис` };
  }
  if (S.atPc || !S.me || (steps.office && steps.desk)) return null;
  if (!S.room) {
    if (!steps.office) return { pt: tower.reception, level: 0, text: 'Подойдите к ресепшену: оттуда лифт в офис команды' };
    return { pt: tower.elevator, level: 0, text: 'Лифт в офис — в дальнем левом углу лобби' };
  }
  if (!steps.desk) {
    const own = S.room.desks[myCab()];
    const free = own ? [own] : S.room.desks.filter((d) => !d.busy && !(S.cabUid && S.cabUid[d.i]));
    const list = free;
    if (!list.length) return null;
    const p = S.pos;
    const d = list.reduce((a, b) => (Math.hypot(a.seat.x - p.x, a.seat.z - p.z) <= Math.hypot(b.seat.x - p.x, b.seat.z - p.z) ? a : b));
    return { pt: d.seat, level: S.room.level, text: own ? 'Ваш кабинет — дверь с вашим именем: за компьютером настоящая доска проекта' : 'Сядьте за свободный стол: на компьютере настоящая доска проекта' };
  }
  return null;
}

function updateGoal(t) {
  const g = goalNow();
  const placeOpen = !$('cityPlace').classList.contains('hidden');
  const netOpen = !$('cityNet').classList.contains('hidden');
  const chip = $('cityGoal');
  chip.classList.toggle('hidden', !g || placeOpen || netOpen);
  if (g && $('cityGoalText').textContent !== g.text) $('cityGoalText').textContent = g.text;
  const gx = $('cityGoalX');
  if (gx) { const on = !!(g && g === S.invite); gx.classList.toggle('hidden', !on); gx.classList.toggle('flex', on); }
  updateGps(t, g); // стрелки на полу видны и при открытой подсказке места
  beacon.visible = !!g && g.level === S.level && !placeOpen;
  if (beacon.visible) {
    beacon.position.set(g.pt.x, floorAt(g.level), g.pt.z);
    const { ring, arrow } = beacon.userData;
    arrow.position.y = 2.9 + Math.sin(t * 3) * 0.18;
    arrow.rotation.y = t * 1.5;
    const k = 1 + (Math.sin(t * 3) + 1) * 0.08;
    ring.scale.set(k, k, k);
  }
}

/** Раздвижные двери кабинетов: открываются перед тем, кто подошёл (кроме чужого кабинета с «не беспокоить») */
function updateDoors(dt) {
  const r = S.office;
  if (!r || !r.updateDoors) return;
  const list = [];
  if (S.level === r.level) list.push({ x: S.pos.x, z: S.pos.z, uid: S.uid });
  for (const p of S.people.values()) if (p.mesh.visible && Math.abs(p.mesh.position.y - r.y) < 1) list.push({ x: p.mesh.position.x, z: p.mesh.position.z, uid: p.uid });
  r.updateDoors(dt, list, doorLocked);
}

// ---------- цикл ----------
let last = performance.now(), slowAcc = 0;
function frame(nowPerf) {
  requestAnimationFrame(frame);
  const raw = (nowPerf - last) / 1000;
  const dt = Math.min(0.05, raw);
  last = nowPerf;
  if (raw < 0.5) watchFps(raw);
  if (!S.me) { skyDome.position.copy(camera.position); renderer.render(scene, camera); return; }
  const now = Date.now();
  const t = nowPerf / 1000;
  if (!S.atPc) { updateMe(dt, now); updateCut(); } else animatePerson(S.me, t, 'sit');
  updateZone();
  // звук видео в чилл-зоне идёт вместо музыки
  MUSIC.update(S.room && S.room.chillAt && !S.atPc && !S.editing && !S.relaxSound ? S.room.chillAt(S.pos.x, S.pos.z) : 0, dt);
  updatePeople(dt, now);
  updateDoors(dt);
  updateVoice(dt);
  updateCamera(dt);
  tourCam();
  updateScreenVideo();
  updateStages(dt);
  updateHolos(t);
  updateClock(t);
  updateRoomLight(dt);
  updateGoal(t);
  skyDome.position.copy(camera.position);
  slowAcc += dt;
  if (slowAcc > 0.4) {
    slowAcc = 0; musicBtn(); paintGuestBtn(); paintRouteBtn();
    // пульс: раз в 2,5 секунды напоминаем, где стою, — если что-то потерялось в сети, место у всех само поправится
    if (now - lastSent > 2500) { lastSent = now; sendPos(); }
    updateSeating(); renderPlace(false); updateSky(now); paintWall(); zoneStatus(now); maybeTour(); guideToMyCabin();
    if (S.myFace || S.faces.size || S.faceView.size) { syncFaces(); syncStage(); }
    const mn = Math.floor(now / 60000);
    if (mn !== S.wallMin && S.office && S.office.tickWall) { S.wallMin = mn; S.office.tickWall(now); }
  }
  renderer.render(scene, camera);
}

// Экономия: вкладка скрыта больше минуты — отключаемся от комнаты; вернулись — подключаемся
let hiddenTimer = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    hiddenTimer = setTimeout(() => {
      if (room.api && LIVE) {
        // запомнить микрофон: вернулись — включим как было (раньше он молча оставался выключенным)
        S.resumeMic = voice ? voice.mode() : 'off';
        stopFace(true);
        room.api.close(); setNet('off', 'Офис на паузе, пока вкладка скрыта.'); S.paused = true; closeVoice();
      }
    }, 60000);
  } else {
    clearTimeout(hiddenTimer);
    last = performance.now();
    if (S.paused && room.api) {
      S.paused = false; makeVoice(); room.api.open();
      if (voice && S.resumeMic && S.resumeMic !== 'off') { voice.setMode(S.resumeMic); toast('Вы снова в офисе: микрофон включён.'); }
      S.resumeMic = null;
    }
    pollPresence();
  }
});
setInterval(pollPresence, 60000);

updateSky(Date.now());
applyCam();
requestAnimationFrame(frame);
window.__officeStarted = true;
if (GUEST) startGuest(); else if (DEMO) startDemo(); else startReal();
