// Blocko City — игра: герой, коллеги, камера, GPS, бизнесы, рабочий компьютер.
// Город только читает данные Blocko (проекты, участники, кто сейчас на доске) и никак не меняет доски и задачи.
import { THREE, buildWorld, makeCar, makeBike, makeTraffic, route, routeIn, lotOf, colorOf, labelSprite } from './city-world.js';
import { makePerson, setPersonName, setPersonLook, setPersonVisible, animatePerson } from './city-person.js';
import { connectRoom, demoRoom } from './city-net.js';
import { buildRoom } from './city-rooms.js';

const Econ = window.BlockoCityEcon;
const Office = window.BlockoCityOffice;
const Look = window.BlockoCityLook;
const $ = (id) => document.getElementById(id);
const esc = (s) => (window.BlockoSec ? window.BlockoSec.esc(s) : String(s == null ? '' : s).replace(/[&<>"'`]/g, (c) => `&#${c.charCodeAt(0)};`));
const params = new URLSearchParams(location.search);
const DEMO = params.has('demo');
const HIDE_CARD_KEY = 'blocko_city_hide_card';
const BOARDS_KEY = 'blocko_city_boards';
const TZ = -new Date().getTimezoneOffset() / 60;
const icons = () => window.lucide && window.lucide.createIcons();

// ---------- сцена ----------
const canvas = $('cityCanvas');
const coarse = matchMedia('(pointer: coarse)').matches;
const renderer = new THREE.WebGLRenderer({ canvas, antialias: !coarse || devicePixelRatio < 2, powerPreference: 'high-performance' });
renderer.setPixelRatio(Math.min(devicePixelRatio, coarse ? 1.25 : 1.5));
renderer.shadowMap.enabled = !coarse;
renderer.shadowMap.type = THREE.PCFSoftShadowMap;
renderer.outputColorSpace = THREE.SRGBColorSpace;
renderer.toneMapping = THREE.ACESFilmicToneMapping;
renderer.toneMappingExposure = 1.1;
renderer.localClippingEnabled = true; // разрез крыш и этажей там, где герой
const scene = new THREE.Scene();
const camera = new THREE.PerspectiveCamera(55, 1, 0.5, 900);
const hemi = new THREE.HemisphereLight(0xffffff, 0x9fae94, 0.8); // снизу чуть зелёный отсвет травы
const sun = new THREE.DirectionalLight(0xfff3df, 1.6); // тёплое солнце
sun.castShadow = true;
sun.shadow.mapSize.set(coarse ? 1024 : 2048, coarse ? 1024 : 2048);
sun.shadow.bias = -0.0004;
sun.shadow.normalBias = 0.03;
Object.assign(sun.shadow.camera, { left: -60, right: 60, top: 60, bottom: -60, near: 1, far: 220 });
scene.add(hemi, sun, sun.target);
scene.fog = new THREE.Fog(0xdbeafe, 160, 420);

// Небо: купол с плавным переходом от горизонта к зениту, всегда вокруг камеры
const skyUni = { top: { value: new THREE.Color(0x60a5fa) }, bottom: { value: new THREE.Color(0xe0f2fe) } };
const skyDome = new THREE.Mesh(
  new THREE.SphereGeometry(700, 32, 16),
  new THREE.ShaderMaterial({
    uniforms: skyUni, side: THREE.BackSide, depthWrite: false, fog: false,
    vertexShader: 'varying float vH; void main(){ vH = normalize(position).y; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
    fragmentShader: 'uniform vec3 top; uniform vec3 bottom; varying float vH; void main(){ gl_FragColor = vec4(mix(bottom, top, smoothstep(0.0, 0.55, vH)), 1.0);' + '\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}',
  }),
);
skyDome.renderOrder = -1;
skyDome.frustumCulled = false;
scene.add(skyDome);
// Мягкие отражения на стекле, металле и машинах: из того же неба, считаются один раз
{
  const envScene = new THREE.Scene();
  const envSky = skyDome.clone(); envSky.material = skyDome.material.clone();
  envSky.material.uniforms = { top: { value: new THREE.Color(0x93c5fd) }, bottom: { value: new THREE.Color(0xd4d4d8) } };
  envScene.add(envSky);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(envScene, 0.04).texture;
  pmrem.dispose();
}

const world = buildWorld(scene);
const traffic = makeTraffic(scene, coarse ? 5 : 8);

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
  uid: null, name: 'Вы', boardId: null, board: null, boards: [],
  econ: null, owners: {}, homes: {}, live: false,
  needs: null, mode: 'walk', cam: 'follow',
  me: null, vehicle: null, pos: { x: 0, z: 0 }, rot: 0,
  people: new Map(), // uid → {name, status, mesh, live, target}
  myDesk: null, place: null, placeKey: '', gps: null, autopilot: false, show: null,
  floors: [], rooms: [], seats: 3, room: null, seating: new Map(), prefs: { noUrgent: false },
  cards: [], cardsUnsub: null, screenTimer: null,
  level: 0, house: null, look: null, // этаж героя: 0 — улица и лобби; в башне 1…N; в коттедже 0 или 1
};
const room = { api: null };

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
  S.me = makePerson(S.uid || 'me', S.name, S.look);
  const o = world.places.office;
  S.pos = { x: o.door.x, z: o.door.z + 4 };
  S.level = 0;
  S.me.position.set(S.pos.x, 0, S.pos.z);
  scene.add(S.me);
  setVehicle(S.mode);
}

/** Бизнесы с залами (ресторан, кофейня, автосалон, стройфирма, прокат, магазин заправки) */
const SHOPS = Object.values(world.places).filter((pl) => pl.counter);
const shopAt = (p) => SHOPS.find((sh) => sh.inside(p)) || null;
/** Внутри здания (лобби, этаж, дом, бизнес) — только пешком */
const indoors = () => S.level > 0 || world.tower.inside(S.pos) || !!world.homes.at(S.pos) || !!shopAt(S.pos);

function setVehicle(mode) {
  if (S.vehicle) { S.me.remove(S.vehicle); S.vehicle = null; }
  S.mode = mode;
  setPersonVisible(S.me, mode !== 'car');
  if (mode === 'car') { S.vehicle = makeCar(colorOf(S.uid || 'me').getHex()); S.me.add(S.vehicle); }
  if (mode === 'bike') { S.vehicle = makeBike(); S.me.add(S.vehicle); }
  if (S.me.userData.label) S.me.userData.label.position.y = mode === 'car' ? 3.4 : mode === 'bike' ? 3.0 : 2.6;
  const icon = { walk: 'footprints', bike: 'bike', car: 'car' }[mode];
  $('cityMode').innerHTML = `<i data-lucide="${icon}" class="w-5 h-5"></i>`;
  icons();
}

function modesAvailable() {
  const out = ['walk'];
  if (S.needs && S.needs.bikeUntil > Date.now()) out.push('bike');
  if (S.econ && S.econ.owned && S.econ.owned.car) out.push('car');
  return out;
}

// ---------- потребности ----------
const needsKey = () => `blocko_city_needs_${S.uid || 'demo'}`;
function loadNeeds() {
  try { S.needs = { ...Econ.freshNeeds(), bikeUntil: 0, ...JSON.parse(localStorage.getItem(needsKey()) || 'null') }; } catch (e) { S.needs = { ...Econ.freshNeeds(), bikeUntil: 0 }; }
}
function saveNeeds() { try { localStorage.setItem(needsKey(), JSON.stringify(S.needs)); } catch (e) { /* нет места */ } }

function renderNeeds() {
  const n = S.needs;
  const bar = (id, v, low) => {
    const el = $(id);
    el.querySelector('.city-bar > span').style.width = `${Math.round(v)}%`;
    el.classList.toggle('is-low', v < low);
  };
  bar('needSatiety', n.satiety, 15);
  bar('needHealth', n.health, 30);
  bar('needFuel', n.fuel, 10);
  $('needFuel').classList.toggle('hidden', !(S.econ && S.econ.owned && S.econ.owned.car));
  $('needCoffee').classList.toggle('hidden', !(n.coffeeUntil > Date.now()));
  $('needBike').classList.toggle('hidden', !(n.bikeUntil > Date.now()));
  document.body.classList.toggle('city-weak', Econ.weak(n));
  if (S.mode === 'bike' && !(n.bikeUntil > Date.now())) setVehicle('walk');
}

// ---------- ввод ----------
const keys = new Set();
const stick = { x: 0, y: 0 };
addEventListener('keydown', (e) => {
  if (e.target && /INPUT|TEXTAREA|SELECT/.test(e.target.tagName)) return;
  keys.add(e.code);
  if (e.code === 'KeyC') cycleCam();
  if (e.code === 'KeyV') cycleMode();
  if (e.code === 'KeyG') openGps();
  if (e.code === 'KeyE') { const b = $('cityPlaceActions').querySelector('.is-main'); if (b && !b.disabled) b.click(); }
  if (e.code === 'Escape') { closeSheet(); closePc(); }
  if (/Arrow|KeyW|KeyA|KeyS|KeyD/.test(e.code)) { S.autopilot = false; }
});
addEventListener('keyup', (e) => keys.delete(e.code));
addEventListener('blur', () => keys.clear());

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
    if (len > 0.2) S.autopilot = false;
  };
  el.addEventListener('pointerdown', (e) => { id = e.pointerId; el.setPointerCapture(id); move(e); });
  el.addEventListener('pointermove', (e) => { if (e.pointerId === id) move(e); });
  const end = () => { id = null; stick.x = 0; stick.y = 0; knob.style.transform = ''; };
  el.addEventListener('pointerup', end);
  el.addEventListener('pointercancel', end);
}

// ---------- камера ----------
const cam = { yaw: Math.PI, pitch: 0.5, dist: 16, manualUntil: 0 };
const CAMS = ['follow', 'top', 'free'];
const CAM_NAMES = { follow: 'Камера за героем', top: 'Вид сверху', free: 'Свободная камера: тяните мышью или пальцем' };
function cycleCam() {
  S.cam = CAMS[(CAMS.indexOf(S.cam) + 1) % CAMS.length];
  if (S.cam === 'top') { cam.pitch = 1.25; cam.dist = 70; }
  if (S.cam === 'follow') { cam.pitch = 0.5; cam.dist = 16; }
  if (S.cam === 'free') { cam.pitch = 0.75; cam.dist = 40; }
  toast(CAM_NAMES[S.cam]);
}
/** Наклон: в помещении можно почти до горизонта и чуть снизу, на улице — от горизонта до зенита */
const pitchLimits = () => (indoors() ? [-0.3, 1.55] : [0.03, 1.55]);
const distLimits = () => (indoors() ? [2.2, 60] : [5, 140]);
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
      // два пальца — приблизить или отдалить
      const [a, b] = [...ptrs.values()];
      const d = Math.hypot(a.x - b.x, a.y - b.y);
      if (pinch) { const [lo, hi] = distLimits(); cam.dist = Math.max(lo, Math.min(hi, cam.dist * (pinch / d))); }
      pinch = d;
      return;
    }
    const [lo, hi] = pitchLimits();
    cam.yaw -= (cur.x - prev.x) * 0.006;
    cam.pitch = Math.max(lo, Math.min(hi, cam.pitch + (cur.y - prev.y) * 0.004));
  });
  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    const [lo, hi] = distLimits();
    cam.dist = Math.max(lo, Math.min(hi, cam.dist * (e.deltaY > 0 ? 1.1 : 0.9)));
  }, { passive: false });
}

/** Где луч от героя к камере упрётся в стену помещения (ниже среза крыши). Возвращает долю пути 0..1 */
function camHit(ox, oy, oz, dx, dy, dz) {
  let cutY = null;
  if (S.shop) cutY = S.shop.cutTop;
  else if (S.house) cutY = S.house.floorY(S.level) + 3.2;
  if (cutY === null) return 1;
  let best = 1;
  for (const w of world.walls) {
    if (!w.cam || (w.lv || 0) !== S.level) continue;
    // пересечение отрезка с прямоугольником стены (метод плит)
    let t0 = 0, t1 = best;
    for (const [o, d, lo, hi] of [[ox, dx, w.x1, w.x2], [oz, dz, w.z1, w.z2]]) {
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { t0 = 2; break; } continue; }
      let a = (lo - o) / d, b = (hi - o) / d;
      if (a > b) [a, b] = [b, a];
      t0 = Math.max(t0, a); t1 = Math.min(t1, b);
      if (t0 > t1) break;
    }
    if (t0 <= t1 && t0 < best && oy + dy * t0 < cutY) best = t0;
  }
  return best;
}

const camPos = new THREE.Vector3();
let camReady = false;
function updateCamera(dt, t) {
  if (S.show) {
    const s = S.show;
    const a = t * 0.15;
    camera.position.set(s.x + Math.sin(a) * s.r, s.y, s.z + Math.cos(a) * s.r);
    camera.lookAt(s.lx, s.ly, s.lz);
    if (performance.now() > s.until) { S.show = null; camReady = false; }
    return;
  }
  const p = S.me.position;
  const gy = p.y;
  if (S.cam === 'follow' && performance.now() > cam.manualUntil && S.moving) {
    const target = S.rot + Math.PI;
    let d = target - cam.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    cam.yaw += d * Math.min(1, dt * 2.5);
  }
  // крутить можно как угодно; внутри зданий отдаление поменьше, чтобы было видно комнату
  const [plo, phi] = pitchLimits(), [dlo, dhi] = distLimits();
  cam.pitch = Math.max(plo, Math.min(phi, cam.pitch));
  cam.dist = Math.max(dlo, Math.min(dhi, cam.dist));
  const h = Math.sin(cam.pitch) * cam.dist, r = Math.cos(cam.pitch) * cam.dist;
  const ox = p.x, oy = gy + 1.5, oz = p.z;
  const dx = Math.sin(cam.yaw) * r, dy = h + 0.5, dz = Math.cos(cam.yaw) * r;
  // в помещении камера не проходит сквозь стены: встаёт перед ними
  const k = indoors() ? Math.max(0.12, camHit(ox, oy, oz, dx, dy, dz) - 0.35 / Math.max(1, Math.hypot(dx, dz))) : 1;
  const want = new THREE.Vector3(ox + dx * k, Math.max(gy + 0.35, oy + dy * k), oz + dz * k);
  if (!camReady || camPos.distanceTo(want) > 40) camPos.copy(want);
  else camPos.lerp(want, Math.min(1, dt * 12));
  camReady = true;
  camera.position.copy(camPos);
  camera.lookAt(ox, oy, oz);
}

// ---------- движение ----------
function blocked(x, z, r) {
  const lv = S.level;
  for (const w of world.walls) if ((w.lv || 0) === lv && x + r > w.x1 && x - r < w.x2 && z + r > w.z1 && z - r < w.z2) return true;
  return false;
}

/** Высота пола под точкой на этаже l: в башне — этаж, в доме — его этаж, на улице — земля */
function floorAt(pos, l) {
  if (!l) return 0;
  if (world.tower.inside(pos)) return Office.levelY(l);
  const h = world.homes.at(pos);
  return h ? h.floorY(l) : 0;
}

/** Разрез: башня и дом, где стоит герой, показываются без крыши выше его этажа */
function updateCut() {
  world.tower.setCut(world.tower.inside(S.pos) ? world.tower.cutFor(S.level) : Infinity);
  S.house = world.homes.update(S.pos, S.level);
  if (!S.house && !S.room && S.level) S.level = 0; // вышли из дома — снова улица
  const was = S.shop;
  S.shop = S.level ? null : shopAt(S.pos);
  for (const sh of SHOPS) sh.setCut(sh === S.shop);
  if (S.shop && S.shop !== was && !S.autopilot) toast(`${S.shop.name}: стойка с покупками впереди.`);
}

let lastSent = 0, wasMoving = false;
function updateMe(dt, now) {
  let ix = 0, iz = 0;
  if (keys.has('KeyW') || keys.has('ArrowUp')) iz += 1;
  if (keys.has('KeyS') || keys.has('ArrowDown')) iz -= 1;
  if (keys.has('KeyA') || keys.has('ArrowLeft')) ix -= 1;
  if (keys.has('KeyD') || keys.has('ArrowRight')) ix += 1;
  ix += stick.x; iz -= stick.y;
  let vx = 0, vz = 0;
  if (S.autopilot && S.gps && S.gps.pts.length) {
    const tgt = S.gps.pts[0];
    const dx = tgt.x - S.pos.x, dz = tgt.z - S.pos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1.2) { S.gps.pts.shift(); if (!S.gps.pts.length) arrive(); } else { vx = dx / d; vz = dz / d; }
  } else if (ix || iz) {
    const fx = -Math.sin(cam.yaw), fz = -Math.cos(cam.yaw);
    const rx = Math.cos(cam.yaw), rz = -Math.sin(cam.yaw);
    vx = fx * iz + rx * ix; vz = fz * iz + rz * ix;
    const len = Math.hypot(vx, vz);
    if (len > 1) { vx /= len; vz /= len; }
  }
  const moving = Math.hypot(vx, vz) > 0.05;
  S.moving = moving;
  const was = { x: S.pos.x, z: S.pos.z };
  if (moving) {
    const sp = Econ.speed(S.needs, S.mode, now);
    // в зданиях герой «тоньше»: проходит в двери и между мебелью
    const r = S.mode === 'car' ? 1.4 : (indoors() ? 0.3 : 0.55);
    const nx = S.pos.x + vx * sp * dt, nz = S.pos.z + vz * sp * dt;
    if (!blocked(nx, S.pos.z, r)) S.pos.x = nx;
    if (!blocked(S.pos.x, nz, r)) S.pos.z = nz;
    S.rot = Math.atan2(vx, vz);
    if (S.mode === 'car') S.needs = Econ.drive(S.needs, dt * 1000);
  }
  S.me.position.set(S.pos.x, floorAt(S.pos, S.level), S.pos.z);
  let d = S.rot - S.me.rotation.y;
  d = Math.atan2(Math.sin(d), Math.cos(d));
  S.me.rotation.y += d * Math.min(1, dt * 10);
  // шаг героя — по тому, сколько он реально прошёл (у стены не «бежит на месте»)
  const went = dt > 0 ? Math.hypot(S.pos.x - was.x, S.pos.z - was.z) / dt : 0;
  if (S.vehicle && S.vehicle.userData.roll) S.vehicle.userData.roll(went * dt);
  animatePerson(S.me, now / 1000, S.mode === 'bike' ? 'bike' : (moving && S.mode === 'walk' && went > 0.3 ? 'walk' : 'idle'), { speed: went });
  if (S.vehicle && S.vehicle.userData.hazard) {
    const on = Econ.hazard(S.needs, S.mode) && Math.floor(now / 450) % 2 === 0;
    S.vehicle.userData.hazard.forEach((l) => { l.visible = on; });
  }
  // В комнату — только пока двигаемся, ~4 раза в секунду, и один раз при остановке
  if ((moving && now - lastSent > 250) || (!moving && wasMoving)) {
    lastSent = now;
    sendPos();
  }
  wasMoving = moving;
}

function sendPos() {
  room.api && room.api.send({ t: 'pos', x: S.pos.x, z: S.pos.z, r: S.rot, m: S.mode, l: S.level });
}

function cycleMode() {
  if (indoors()) { toast('В здании — только пешком.'); return; }
  const list = modesAvailable();
  if (list.length === 1) { toast('Велосипед можно взять в прокате, машину купить в автосалоне.'); return; }
  setVehicle(list[(list.indexOf(S.mode) + 1) % list.length]);
}

// ---------- коллеги ----------
const ROADSIDE = 5.6; // пешеходы идут по тротуару, в стороне от машин
const POIS = ['restaurant', 'cafe', 'park', 'bikes', 'tower', 'fuel', 'carDealer', 'builder'];
function walkLoop(uid) {
  let h = 0;
  for (const c of uid) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const stops = [POIS[h % 8], POIS[(h >> 3) % 8], POIS[(h >> 6) % 8], 'office'].map((t) => world.places[t].door);
  const pts = [];
  for (let i = 0; i < stops.length; i++) pts.push(...route(stops[i], stops[(i + 1) % stops.length]));
  let len = 0;
  const segs = [];
  for (let i = 0; i < pts.length - 1; i++) { const l = Math.hypot(pts[i + 1].x - pts[i].x, pts[i + 1].z - pts[i].z); if (l > 0.01) { segs.push({ a: pts[i], b: pts[i + 1], l, at: len }); len += l; } }
  return { segs, len, off: h % 997 };
}

function membersSorted() {
  const b = S.board || {};
  const users = b.users || {};
  const ids = Array.from(new Set([b.owner, ...(b.members || [])].filter(Boolean)));
  return ids.sort((a, c) => (a === b.owner ? -1 : c === b.owner ? 1 : String((users[a] || {}).name || '').localeCompare(String((users[c] || {}).name || ''), 'ru')));
}
const allDesks = () => S.rooms.flatMap((r) => r.desks);
/** Этаж (номер комнаты) для вкладки; неизвестная вкладка (CRM, удалённая) — первый этаж */
function floorOf(spaceId) {
  const i = S.floors.findIndex((f) => f.id === spaceId);
  return i >= 0 ? i : 0;
}

function personFor(uid, name) {
  let p = S.people.get(uid);
  if (!p) {
    p = { uid, name, status: 'home', mesh: makePerson(uid, name), live: false, target: null, loop: walkLoop(uid), pres: {}, space: '', card: '' };
    scene.add(p.mesh);
    S.people.set(uid, p);
  }
  if (name && name !== p.name) { p.name = name; setPersonName(p.mesh, name); }
  return p;
}

function statusOf(p, now) {
  const r = Office.personStatus({ live: p.live, presence: p.pres, now, hour: new Date(now).getHours() });
  p.space = r.space || '';
  p.card = r.card || '';
  return r.st;
}
const STATUS_TEXT = { city: 'Сейчас в городе', lk: 'В личном кабинете, ждёт у ресепшена', desk: 'Работает за столом в офисе', walk: 'Не в Blocko, гуляет по городу', home: 'Дома, отдыхает' };
const STATUS_DOT = { city: '#3b82f6', lk: '#8b5cf6', desk: '#22c55e', walk: '#f59e0b', home: '#a1a1aa' };
function statusLine(p) {
  if (p.status === 'desk') {
    const f = S.floors[floorOf(p.space)];
    return `Работает на этаже «${f ? f.name : 'Главная'}»${p.card ? `: ${p.card}` : ''}`;
  }
  return STATUS_TEXT[p.status] || '';
}
function hashCode(str) { let h = 0; for (const c of String(str)) h = (h * 31 + c.charCodeAt(0)) >>> 0; return h; }

/** Кто за каким столом: коллеги рассаживаются по этажам своих вкладок, мимо стола, за которым сижу я */
function updateSeating() {
  const byFloor = new Map();
  for (const p of S.people.values()) {
    if (p.status !== 'desk') continue;
    const f = floorOf(p.space);
    if (!byFloor.has(f)) byFloor.set(f, []);
    byFloor.get(f).push(p.uid);
  }
  S.seating = new Map();
  for (const [f, uids] of byFloor) {
    const room = S.rooms[f];
    if (!room) continue;
    const taken = new Set(S.myDesk && S.myDesk.room === room ? [S.myDesk.desk.i] : []);
    for (const [uid, i] of Office.assignDesks(uids, room.desks.length, taken)) S.seating.set(uid, { room, i });
  }
}

/** Над монитором коллеги — задача, которую он открыл (если он не скрыл это) */
function setDeskTag(d, text) {
  if (d.tagText === text) return;
  if (d.tag) { scene.remove(d.tag); d.tag.material.map.dispose(); d.tag = null; }
  d.tagText = text;
  if (!text) return;
  d.tag = labelSprite(text.length > 38 ? `${text.slice(0, 37)}…` : text, { size: 20, scale: 0.5, bg: 'rgba(239,246,255,0.95)' });
  d.tag.position.set(d.x, d.y + 2.5, d.z - 0.4);
  scene.add(d.tag);
}

/** Где сидит человек за столом: стул чуть ближе к столу, чем точка, куда к нему подходят */
const sitSpot = (d) => ({ x: d.x, z: d.z + 0.9 });

/** Плавный поворот фигуры к углу a (без рывков на углах улиц и при новых данных из сети) */
function turnTo(mesh, a, dt) {
  const d = Math.atan2(Math.sin(a - mesh.rotation.y), Math.cos(a - mesh.rotation.y));
  mesh.rotation.y += Math.abs(d) > 2.5 && dt === 0 ? d : d * Math.min(1, dt * 9);
}

function updatePeople(dt, now) {
  const t = now / 1000;
  const desks = allDesks();
  for (const d of desks) { d.busy = false; d.who = ''; }
  const o = world.places.office;
  const myRoom = S.room;
  let lkN = 0;
  for (const p of S.people.values()) {
    p.status = statusOf(p, now);
    let vis = p.status !== 'home';
    let state = 'idle';
    const m = p.mesh.position;
    if (p.status === 'city' && p.target) {
      const k = Math.min(1, dt * 8);
      const dx = p.target.x - m.x, dz = p.target.z - m.z;
      const l = p.target.l || 0;
      if (Math.hypot(dx, dz) > 30 || (p.lv || 0) !== l) { m.x = p.target.x; m.z = p.target.z; } // лифт или лестница: сразу на этаж
      else { if (Math.hypot(dx, dz) > 0.05) state = 'walk'; m.x += dx * k; m.z += dz * k; p.speed = dt > 0 ? Math.hypot(dx * k, dz * k) / dt : 0; }
      p.lv = l;
      m.y = floorAt(m, l);
      turnTo(p.mesh, p.target.r || 0, dt);
      if (p.target.m === 'bike') state = 'bike';
      // На этаже башни коллегу видно, только когда вы на том же этаже
      if (l > 0 && world.tower.inside(m)) vis = vis && !!myRoom && myRoom.level === l;
    } else if (p.status === 'lk') {
      // В личном кабинете — ждёт у ресепшена в лобби
      const a = lkN++;
      m.set(o.reception.x - 3 + (a % 4) * 1.6, 0, o.reception.z + 1.2 + Math.floor(a / 4) * 1.4);
      p.mesh.rotation.y = Math.PI;
      p.lv = 0;
    } else if (p.status === 'desk') {
      const seat = S.seating.get(p.uid);
      const room = seat ? seat.room : S.rooms[floorOf(p.space)];
      const d = seat && seat.i >= 0 ? room.desks[seat.i] : null;
      if (d) { const sp = sitSpot(d); m.set(sp.x, d.y, sp.z); p.mesh.rotation.y = Math.PI; d.busy = true; d.who = p.card; state = 'sit'; }
      else if (room) { m.set(room.x + room.W / 2 - 3 - (hashCode(p.uid) % 5) * 1.2, room.y, room.z + room.D / 2 - 5); p.mesh.rotation.y = Math.PI; } // мест не хватило — стоит у кухни
      else vis = false;
      p.lv = room ? room.level : 0;
      vis = vis && !!room && myRoom === room;
    } else if (p.status === 'walk') {
      const L = p.loop;
      const dist = (p.loop.off + t * 3) % L.len;
      const s2 = L.segs.find((q) => dist >= q.at && dist < q.at + q.l) || L.segs[0];
      const k = (dist - s2.at) / s2.l;
      const side = ROADSIDE; // по тротуару
      const ang = Math.atan2(s2.b.x - s2.a.x, s2.b.z - s2.a.z);
      m.set(s2.a.x + (s2.b.x - s2.a.x) * k + Math.cos(ang) * side, 0, s2.a.z + (s2.b.z - s2.a.z) * k - Math.sin(ang) * side);
      turnTo(p.mesh, ang, dt);
      p.lv = 0;
      state = 'walk';
      p.speed = 3;
    }
    p.mesh.visible = vis;
    if (vis) animatePerson(p.mesh, t, state, { speed: p.speed });
  }
  const mine = S.myDesk && S.myDesk.desk;
  if (mine && S.atPc) mine.busy = true;
  for (const d of desks) {
    d.screen.emissiveIntensity = d.busy ? 0.9 : (d === mine ? 0.45 : 0.08);
    // ярлык задачи над монитором — только на этаже, где вы стоите
    setDeskTag(d, d.busy && d !== mine && myRoom && myRoom.desks.includes(d) ? d.who : '');
  }
}

async function pollPresence() {
  if (DEMO || !S.boardId || document.hidden) return;
  try {
    const snap = await db.collection('boards').doc(S.boardId).collection('presence').get();
    snap.forEach((doc) => {
      const p = S.people.get(doc.id);
      if (p) p.pres = doc.data() || {};
    });
  } catch (e) { /* нет доступа — покажем без статусов */ }
}

// ---------- дома ----------
function renderHomes() {
  const all = { ...S.homes };
  if (S.econ && S.econ.owned) all[S.uid || 'me'] = { house: S.econ.owned.house || null, name: S.name };
  for (const [uid, h] of Object.entries(all)) world.placeHouse(lotOf(uid), h.house, h.house ? h.name : '');
  if (S.lotMark) scene.remove(S.lotMark);
  if (S.econ && S.econ.owned && S.econ.owned.lot && !S.econ.owned.house) {
    const lot = lotOf(S.uid || 'me');
    S.lotMark = labelSprite('Ваш участок', { size: 24, scale: 0.7 });
    S.lotMark.position.set(lot.x, 3, lot.z);
    scene.add(S.lotMark);
  }
}

// ---------- день и ночь ----------
function updateSky(now) {
  const d = new Date(now);
  const h = d.getHours() + d.getMinutes() / 60;
  const day = Math.max(0, Math.min(1, (Math.sin(((h - 6) / 24) * Math.PI * 2) + 0.25) * 1.4));
  const sky = new THREE.Color(0x0f172a).lerp(new THREE.Color(0xdbeafe), day);
  scene.background = sky;
  scene.fog.color.copy(sky);
  skyUni.bottom.value.copy(sky);
  skyUni.top.value.copy(new THREE.Color(0x0b1120).lerp(new THREE.Color(0x60a5fa), day));
  scene.environmentIntensity = 0.12 + day * 0.33;
  sun.intensity = 0.25 + day * 1.4;
  hemi.intensity = 0.3 + day * 0.5;
  // окна и лампы зажигаются постепенно, в сумерках
  const glow = Math.max(0, Math.min(1, (0.45 - day) / 0.2)) * 0.85;
  for (const w of world.windows) w.material.emissiveIntensity = glow;
  // солнце: утром с востока, вечером с запада; низкое — тёплое, ночью — холодная луна
  const az = ((h - 12) / 12) * Math.PI * 0.85;
  const lift = 0.35 + day * 0.65;
  const lx = Math.sin(az) * 60, lz = 30 + Math.cos(az) * 20, ly = 30 + lift * 60;
  sun.color.set(day < 0.15 ? 0xbfd3ff : 0xfff3df).lerp(new THREE.Color(0xffb070), day < 0.15 ? 0 : Math.max(0, 0.6 - day) * 1.2);
  const p = S.me ? S.me.position : { x: 0, z: 0 };
  // в помещении тени ближе и чётче; точка солнца шагает по сетке, чтобы тени не дрожали
  const span = indoors() ? 28 : 60;
  if (sun.shadow.camera.right !== span) {
    Object.assign(sun.shadow.camera, { left: -span, right: span, top: span, bottom: -span });
    sun.shadow.camera.updateProjectionMatrix();
  }
  const step = (span * 2) / sun.shadow.mapSize.x * 4;
  const sx = Math.round(p.x / step) * step, sz = Math.round(p.z / step) * step;
  sun.position.set(sx + lx, ly, sz + lz);
  sun.target.position.set(sx, 0, sz);
}

// ---------- места и действия ----------
const PLACE_ICON = { restaurant: 'utensils', cafe: 'coffee', fuel: 'fuel', bikes: 'bike', park: 'ferris-wheel', tower: 'tower-control', carDealer: 'car', builder: 'hammer', office: 'building-2', enter: 'door-open', desk: 'monitor', seat: 'monitor', lift: 'arrow-up-down', person: 'message-circle', lot: 'house', stairsUp: 'arrow-up', stairsDown: 'arrow-down', screen: 'presentation' };

function nearPlace() {
  const p = S.pos;
  // Рядом с коллегой — написать ему
  const gy = S.me ? S.me.position.y : 0;
  for (const q of S.people.values()) {
    if (!q.mesh.visible || Math.abs(q.mesh.position.y - gy) > 1) continue;
    if (Math.hypot(p.x - q.mesh.position.x, p.z - q.mesh.position.z) < 1.8) return { type: 'person', uid: q.uid, key: q.uid };
  }
  // Лестница в коттедже
  const h = S.house;
  if (h && h.stairs) {
    if (S.level === 0 && Math.hypot(p.x - h.stairs.bottom.x, p.z - h.stairs.bottom.z) < 1.8) return { type: 'stairsUp', key: h.key };
    if (S.level === 1 && Math.hypot(p.x - h.stairs.top.x, p.z - h.stairs.top.z) < 1.8) return { type: 'stairsDown', key: h.key };
  }
  if (S.room) {
    const r = S.room;
    if (Math.hypot(p.x - r.elevator.x, p.z - r.elevator.z) < 3) return { type: 'lift', key: `r${r.idx}` };
    if (Math.hypot(p.x - r.screenSpot.x, p.z - r.screenSpot.z) < 3.2) return { type: 'screen', key: `s${r.idx}` };
    let best = null, bd = 1.9;
    for (const d of r.desks) {
      const dd = Math.hypot(p.x - d.seat.x, p.z - d.seat.z);
      if (dd < bd) { bd = dd; best = d; }
    }
    if (best) return { type: 'seat', desk: best, key: `${r.idx}:${best.i}:${best.busy}` };
    return null;
  }
  const o = world.places.office;
  if (Math.hypot(p.x - o.elevator.x, p.z - o.elevator.z) < 3) return { type: 'lift', key: 'lobby' };
  if (Math.hypot(p.x - o.reception.x, p.z - o.reception.z) < 3) return { type: 'office' };
  if (S.level) return null;
  const lot = lotOf(S.uid || 'me');
  if (S.econ && S.econ.owned && S.econ.owned.lot && Math.hypot(p.x - lot.x, p.z - lot.z) < 9) return { type: 'lot' };
  // в бизнесе — у стойки; снаружи у двери бизнеса ничего не продают, надо зайти
  if (S.shop) return Math.hypot(p.x - S.shop.counter.x, p.z - S.shop.counter.z) < 3.4 ? { type: S.shop.type, key: 'counter' } : null;
  let best = null, bd = 7.5;
  for (const [type, pl] of Object.entries(world.places)) {
    if (type === 'office') continue;
    const d = Math.hypot(p.x - pl.door.x, p.z - pl.door.z);
    if (d < bd) { bd = d; best = pl.counter ? { type: 'enter', place: pl, key: type } : { type }; }
  }
  return best;
}

function personName(uid) {
  if (!uid) return '';
  if (uid === S.uid || uid === 'me') return 'вы';
  const p = S.people.get(uid);
  return (p && p.name) || 'коллега';
}

function act(label, price, onClick, { main = false, disabled = false, note = '' } = {}) {
  return { label, price, onClick, main, disabled, note };
}

function placeActions(type, near = {}) {
  const e = S.econ || { balance: 0, owned: {} };
  const owned = e.owned || {};
  const acts = [];
  let name = '', note = '';
  const canPay = (p) => S.live && e.balance >= p;
  const svc = (biz, key) => {
    const s = Econ.BUSINESSES[biz].services[key];
    acts.push(act(s.name, s.price, () => send({ t: 'service', biz, service: key }), { main: !acts.length, disabled: !canPay(s.price) }));
  };
  if (type === 'enter') {
    const pl = near.place;
    return { name: pl.name, note: 'Двери открыты: заходите, всё покупается у стойки внутри.', acts: [act('Зайти внутрь', 0, () => walkInto(pl), { main: true })] };
  }
  if (Econ.BUSINESSES[type]) {
    const b = Econ.BUSINESSES[type];
    name = b.name;
    const owner = S.owners[type];
    note = owner ? `Владелец: ${personName(owner)}` : 'Бизнес пока ничей, его можно купить';
  }
  switch (type) {
    case 'restaurant': svc('restaurant', 'meal'); svc('restaurant', 'lunch'); note += '. Поесть нужно два раза в день, иначе тратится здоровье.'; break;
    case 'cafe': svc('cafe', 'coffee'); note += '. Кофе даёт +30% к скорости до полуночи.'; break;
    case 'fuel':
      if (owned.car) svc('fuel', 'fill'); else acts.push(act('Заправка нужна, когда есть машина', 0, null, { disabled: true }));
      break;
    case 'bikes': svc('bikes', 'bike'); note += '. Велосипед едет как машина, бензин не нужен.'; break;
    case 'park': svc('park', 'ride'); break;
    case 'tower': svc('tower', 'view'); note += '. Сверху видно весь город.'; break;
    case 'carDealer':
      for (const k of ['carSmall', 'carCity', 'carSport']) {
        const it = Econ.ITEMS[k];
        acts.push(act(owned.car === k ? `${it.name} (ваша)` : it.name, it.price, () => send({ t: 'buy', item: k }), { disabled: owned.car === k || !canPay(it.price) }));
      }
      break;
    case 'builder':
    case 'lot':
      if (type === 'lot') { name = owned.house ? 'Ваш дом' : 'Ваш участок'; note = 'Стройфирма привезёт материалы и построит дом.'; }
      if (!owned.lot) acts.push(act(Econ.ITEMS.lot.name, Econ.ITEMS.lot.price, () => send({ t: 'buy', item: 'lot' }), { main: true, disabled: !canPay(Econ.ITEMS.lot.price) }));
      for (const k of ['hut', 'house', 'cottage']) {
        const it = Econ.ITEMS[k];
        acts.push(act(owned.house === k ? `${it.name} (ваш)` : `Построить: ${it.name}`, it.price, () => send({ t: 'buy', item: k }), { disabled: !owned.lot || owned.house === k || !canPay(it.price) }));
      }
      break;
    case 'office': {
      name = world.places.office.name;
      const working = Array.from(S.people.values()).filter((p) => p.status === 'desk').length;
      note = `Этажей-офисов: ${S.floors.length}, мест на каждом: ${S.seats}.` + (working ? ` Сейчас за работой: ${working}.` : '') + ' Лифт в левом дальнем углу лобби.';
      acts.push(act('Маршрут к лифту', 0, () => startGps(world.places.office.elevator, 'Лифт'), { main: true }));
      break;
    }
    case 'lift': {
      name = 'Лифт';
      note = S.room ? `Вы на этаже «${S.room.name}».` : 'Каждая вкладка доски — свой этаж.';
      S.floors.forEach((f, i) => {
        if (S.room && S.room.idx === i) return;
        acts.push(act(`${Office.floorLabel(i)}: ${f.name}`, 0, () => goFloor(i), { main: !acts.length && !S.room }));
      });
      if (S.room) acts.unshift(act('Этаж 1: лобби и ресепшен', 0, goLobby, { main: true }));
      break;
    }
    case 'stairsUp':
      name = 'Лестница';
      note = 'На втором этаже спальня, кабинет и ванная.';
      acts.push(act('Подняться на второй этаж', 0, () => useStairs(1), { main: true }));
      break;
    case 'stairsDown':
      name = 'Лестница';
      note = 'Внизу гостиная и кухня.';
      acts.push(act('Спуститься на первый этаж', 0, () => useStairs(0), { main: true }));
      break;
    case 'screen':
      name = 'Большой экран этажа';
      note = 'Доска этой вкладки, только просмотр. Работать с задачами — за компьютером.';
      acts.push(act('Смотреть на экран', 0, openScreen, { main: true }));
      break;
    case 'seat': {
      const d = near.desk;
      const mine = S.myDesk && S.myDesk.desk === d;
      name = d.boss ? 'Стол руководителя' : (mine ? 'Мой стол' : 'Рабочее место');
      note = d.busy && !mine ? 'Здесь уже работает коллега. Сядьте за свободный стол.' : 'Сесть можно за любой свободный стол. На компьютере — настоящая доска этой вкладки.';
      acts.push(act('Сесть за компьютер', 0, () => sitAt(S.room, d), { main: true, disabled: d.busy && !mine }));
      break;
    }
    case 'person': {
      const q = S.people.get(near.uid);
      name = q ? q.name : 'Коллега';
      note = q ? statusLine(q) : '';
      acts.push(act('Написать', 0, () => openMessage(near.uid), { main: true }));
      break;
    }
    default: break;
  }
  if (Econ.BUSINESSES[type]) {
    const b = Econ.BUSINESSES[type];
    const owner = S.owners[type];
    const mine = owner && (owner === S.uid || owner === 'me');
    if (mine) acts.push(act(`Касса: забрать доход`, e.pending || 0, () => send({ t: 'collect' }), { disabled: !S.live || !(e.pending > 0) }));
    else if (!owner && !e.business) acts.push(act(`Купить бизнес «${b.name}»`, b.price, () => send({ t: 'bizBuy', type }), { disabled: !canPay(b.price) }));
  }
  return { name, note, acts };
}

function renderPlace(force) {
  const near = nearPlace();
  const key = near ? `${near.type}|${near.key || ''}|${JSON.stringify(S.econ)}|${JSON.stringify(S.owners)}|${S.live}|${S.floors.length}` : '';
  if (!force && key === S.placeKey) return;
  S.placeKey = key;
  const box = $('cityPlace');
  if (!near || $('cityPc').classList.contains('hidden') === false) { box.classList.add('hidden'); return; }
  const { name, note, acts } = placeActions(near.type, near);
  $('cityPlaceName').textContent = name;
  $('cityPlaceNote').textContent = note + (S.live || !Econ.BUSINESSES[near.type] ? '' : ' Покупки заработают, когда включат онлайн-комнату города.');
  $('cityPlaceIcon').innerHTML = `<i data-lucide="${PLACE_ICON[near.type] || 'store'}" class="w-5 h-5"></i>`;
  const wrap = $('cityPlaceActions');
  wrap.textContent = '';
  for (const a of acts) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'city-act' + (a.main ? ' is-main' : '');
    b.disabled = a.disabled || !a.onClick;
    b.innerHTML = `<span>${esc(a.label)}</span>${a.price ? `<span class="city-price">${a.price} блоков</span>` : ''}`;
    if (a.onClick) b.addEventListener('click', a.onClick);
    wrap.appendChild(b);
  }
  box.classList.remove('hidden');
  icons();
}

function send(msg) {
  if (!room.api || !S.live) { toast('Онлайн-комната города пока не включена.'); return; }
  room.api.send(msg);
}

/** Что даёт купленная услуга герою */
function applyService(b) {
  const now = Date.now();
  const n = S.needs;
  if (b.service === 'meal' || b.service === 'lunch') { S.needs = Econ.eat(n, b.service); toast(b.service === 'lunch' ? 'Сыты и здоровы.' : 'Вкусно. Сытость вернулась.'); }
  if (b.service === 'coffee') { S.needs = { ...n, coffeeUntil: Econ.coffeeUntil(now, TZ) }; toast('Кофе бодрит до полуночи: +30% к скорости.'); }
  if (b.service === 'fill') { S.needs = Econ.refuel(n); toast('Полный бак.'); }
  if (b.service === 'bike') {
    S.needs = { ...n, bikeUntil: Econ.coffeeUntil(now, TZ) };
    if (indoors()) { S.waitingVehicle = 'bike'; toast('Велосипед ваш до полуночи, он ждёт у входа.'); } else { setVehicle('bike'); toast('Велосипед ваш до полуночи.'); }
  }
  if (b.service === 'ride') {
    const p = world.places.park;
    S.show = { x: p.x, y: 9, z: p.z, r: 14, lx: p.x, ly: 2, lz: p.z, until: performance.now() + 9000 };
    toast('Карусель! Через несколько секунд вернёмся.');
  }
  if (b.service === 'view') {
    const p = world.places.tower;
    S.show = { x: p.x, y: 70, z: p.z, r: 90, lx: 0, ly: 0, lz: 0, until: performance.now() + 14000 };
    toast('Вид со смотровой башни.');
  }
  saveNeeds();
  renderNeeds();
}

// ---------- сообщения комнаты ----------
function onRoom(m) {
  if (m.t === 'welcome') {
    S.econ = m.econ; S.owners = m.owners || {}; S.homes = m.homes || {}; S.prefs = m.prefs || { noUrgent: false };
    if (m.name) { S.name = m.name; setPersonName(S.me, S.name); }
    // Внешность: на сервере — главная; если там ещё пусто, а в браузере выбрана — отправим
    if (Array.isArray(m.look)) applyMyLook(m.look);
    else if (S.look && room.api) room.api.send({ t: 'look', look: S.look });
    for (const pl of m.players || []) {
      const p = personFor(pl.id, pl.name);
      if (Array.isArray(pl.look)) setPersonLook(p.mesh, pl.look);
      p.live = true;
      if (pl.pos) { p.target = pl.pos; p.mesh.position.set(pl.pos.x, 0, pl.pos.z); } else { const o = world.places.office.door; p.target = { x: o.x, z: o.z, r: 0 }; p.mesh.position.set(o.x, 0, o.z); }
    }
    renderEcon(); renderHomes(); renderPlace(true);
  }
  if (m.t === 'econ') {
    S.econ = m.econ; renderEcon(); renderHomes();
    if (m.bought) applyService(m.bought);
    if (m.collected !== undefined) toast(m.collected > 0 ? `Касса: +${m.collected} блоков` : 'В кассе пока пусто.');
    renderPlace(true);
  }
  if (m.t === 'err') { toast(m.text || 'Не получилось.'); }
  if (m.t === 'urgentOk') { closeSheet(); toast(`Срочное для ${S.pendingUrgent || 'коллеги'} ушло в Telegram.`); }
  if (m.t === 'prefs') { S.prefs = { noUrgent: !!m.noUrgent }; toast(m.noUrgent ? 'Срочные сообщения из города выключены.' : 'Срочные сообщения из города включены.'); }
  if (m.t === 'biz') { S.owners = m.owners || {}; renderPlace(true); }
  if (m.t === 'owned') {
    if (m.id === S.uid || m.id === 'me') { if (S.econ) S.econ.owned = m.owned; } else { const p = S.people.get(m.id); S.homes[m.id] = { house: m.owned.house || null, name: p ? p.name : '' }; }
    renderHomes();
  }
  if (m.t === 'join') { const p = personFor(m.id, m.name); if (Array.isArray(m.look)) setPersonLook(p.mesh, m.look); p.live = true; const o = world.places.office.door; p.target = { x: o.x, z: o.z, r: 0 }; p.mesh.position.set(o.x, 0, o.z); }
  if (m.t === 'leave') { const p = S.people.get(m.id); if (p) p.live = false; }
  if (m.t === 'pos') { const p = personFor(m.id); p.live = true; p.target = m; }
  if (m.t === 'look') {
    if (m.id === S.uid || m.id === 'me') { applyMyLook(m.look); toast('Внешность сохранена, коллеги видят её так же.'); } else setPersonLook(personFor(m.id).mesh, m.look);
  }
  if (m.t === 'name') {
    if (m.id === S.uid || m.id === 'me') { S.name = m.name; setPersonName(S.me, m.name); toast('Имя в городе сохранено.'); } else personFor(m.id, m.name);
  }
}

function setNet(state, text) {
  S.live = state === 'on';
  const el = $('cityNet');
  el.classList.toggle('hidden', state === 'on' || DEMO);
  el.textContent = state === 'connecting' ? 'Подключаюсь к городу…' : (text || '');
  renderPlace(true);
}

function renderEcon() {
  $('cityBalance').textContent = S.econ ? String(S.econ.balance) : '—';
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
  // примеряли внешность и не сохранили — вернуть прежнюю
  if (S.lookDraft) { if (S.me) setPersonLook(S.me, S.lookDraft.saved); S.lookDraft = null; }
}

/** Редактор внешности: цвета — кружками, фасоны — кнопками */
function lookEditorHtml(look) {
  return Look.PARTS.map((part, i) => `
    <div class="mt-2">
      <div class="text-xs text-gray-500 mb-1">${esc(part.name)}: ${esc(part.options[look[i]].name)}</div>
      <div class="flex flex-wrap gap-1.5">${part.options.map((o, k) => (o.color
    ? `<button type="button" data-part="${i}" data-opt="${k}" title="${esc(o.name)}" aria-label="${esc(o.name)}" class="w-7 h-7 rounded-full border-2 ${look[i] === k ? 'border-blue-600 ring-2 ring-blue-500/30' : 'border-white dark:border-gray-700 shadow'}" style="background:${o.color}"></button>`
    : `<button type="button" data-part="${i}" data-opt="${k}" class="h-8 px-2.5 rounded-lg text-sm ${look[i] === k ? 'bg-blue-600 text-white' : 'bg-gray-100 dark:bg-gray-800'}">${esc(o.name)}</button>`)).join('')}</div>
    </div>`).join('');
}
$('citySheetClose').addEventListener('click', closeSheet);

$('cityCoins').addEventListener('click', () => {
  const e = S.econ;
  if (!e) { openSheet('Блоки', '<p class="text-gray-500">Счёт появится, когда включат онлайн-комнату города.</p>'); return; }
  const row = (label, value, hint) => `<div class="city-row"><div class="flex-1"><div class="font-medium">${label}</div>${hint ? `<div class="text-xs text-gray-500">${hint}</div>` : ''}</div><div class="font-semibold tabular-nums">${value}</div></div>`;
  openSheet('Блоки', [
    row('На счету', e.balance),
    row('Заработано в Blocko', e.earnedBlocko, `${e.tasks} задач в «Готово»: 25 за задачу, +10 в срок, +10 важная`),
    row('Доход от бизнеса', e.earnedBusiness, e.business ? `${Econ.BUSINESSES[e.business].name}: в кассе ещё ${e.pending}` : 'Бизнеса пока нет'),
    row('Потрачено', e.spent),
    row('Подарок на старт', Econ.START_COINS),
    '<p class="mt-3 text-xs text-gray-500">Счёт один, но заработанное в Blocko и доход от бизнеса считаются отдельно. Город не влияет на доски и задачи.</p>',
  ].join(''));
});

$('cityPeopleBtn').addEventListener('click', () => {
  const now = Date.now();
  const list = Array.from(S.people.values()).map((p) => ({ p, st: statusOf(p, now) }));
  const order = { city: 0, desk: 1, lk: 2, walk: 3, home: 4 };
  list.sort((a, b) => order[a.st] - order[b.st] || String(a.p.name).localeCompare(String(b.p.name), 'ru'));
  const html = list.length ? list.map(({ p, st }) => `
    <div class="city-row">
      <span class="city-dot" style="background:${STATUS_DOT[st]}"></span>
      <span class="flex-1 min-w-0"><span class="block font-medium truncate">${esc(p.name)}</span><span class="block text-xs text-gray-500">${esc(statusLine(p))}</span></span>
      <button type="button" class="w-9 h-9 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 flex items-center justify-center" data-msg="${esc(p.uid)}" title="Написать"><i data-lucide="message-circle" class="w-4 h-4 text-blue-500"></i></button>
      ${st !== 'home' ? `<button type="button" class="w-9 h-9 rounded-lg hover:bg-gray-100 dark:hover:bg-gray-800 flex items-center justify-center" data-go="${esc(p.uid)}" title="Маршрут"><i data-lucide="navigation" class="w-4 h-4 text-blue-500"></i></button>` : ''}
    </div>`).join('') : '<p class="text-gray-500">В этом проекте пока только вы.</p>';
  openSheet('Коллеги', html);
  $('citySheetBody').querySelectorAll('[data-msg]').forEach((b) => b.addEventListener('click', () => openMessage(b.dataset.msg)));
  $('citySheetBody').querySelectorAll('[data-go]').forEach((b) => b.addEventListener('click', () => {
    const p = S.people.get(b.dataset.go);
    if (!p || p.status === 'home') return;
    const pos = { x: p.mesh.position.x, z: p.mesh.position.z };
    const lv = p.lv || 0;
    startGps(pos, p.name, false, lv > 0 && world.tower.inside(pos) ? S.rooms[lv - 1] || null : null);
    closeSheet();
  }));
});

const hideCard = () => { try { return localStorage.getItem(HIDE_CARD_KEY) === '1'; } catch (e) { return false; } };
$('cityMeBtn').addEventListener('click', () => {
  const e = S.econ || { owned: {} };
  const o = e.owned || {};
  const things = [];
  if (o.car) things.push(Econ.ITEMS[o.car].name);
  if (o.lot) things.push(o.house ? Econ.ITEMS[o.house].name : 'Участок');
  if (e.business) things.push(`Бизнес: ${Econ.BUSINESSES[e.business].name}`);
  const saved = Look.normLook(S.look, S.uid || 'me');
  const draft = saved.slice();
  openSheet('Мой герой', `
    <label class="block text-xs font-medium text-gray-500 mb-1" for="cityNick">Имя в городе (в Blocko остаётся прежним)</label>
    <div class="flex gap-2">
      <input id="cityNick" maxlength="24" value="${esc(S.name)}" class="flex-1 h-10 rounded-xl bg-gray-100 dark:bg-gray-800 px-3 outline-none focus:ring-4 focus:ring-blue-500/20" />
      <button id="cityNickSave" type="button" class="h-10 px-3 rounded-xl bg-blue-600 text-white font-semibold">Сохранить</button>
    </div>
    <div class="mt-4 flex items-center justify-between"><span class="font-medium">Внешность</span><button id="cityLookRandom" type="button" class="text-sm text-blue-600 font-medium">Случайная</button></div>
    <div id="cityLook" class="mt-1">${lookEditorHtml(draft)}</div>
    <button id="cityLookSave" type="button" class="mt-3 w-full h-10 rounded-xl bg-blue-600 text-white font-semibold">Сохранить внешность</button>
    <div class="mt-4 font-medium">Имущество</div>
    <p class="text-gray-500 mt-1">${things.length ? things.map(esc).join(', ') : 'Пока ничего. Блоки даются за задачи в «Готово».'}</p>
    <div class="mt-4 font-medium">Что видят коллеги</div>
    <label class="mt-2 flex items-start gap-3"><input id="cityShowCard" type="checkbox" class="mt-1 w-4 h-4" ${hideCard() ? '' : 'checked'} />
      <span>Показывать на моём мониторе название задачи, которую я открыл на доске</span></label>
    <label class="mt-2 flex items-start gap-3"><input id="cityUrgent" type="checkbox" class="mt-1 w-4 h-4" ${S.prefs.noUrgent ? '' : 'checked'} ${S.live ? '' : 'disabled'} />
      <span>Принимать срочные сообщения из города в Telegram</span></label>
    <p class="mt-4 text-xs text-gray-500">Управление: WASD или стрелки, V — пешком/велосипед/авто, G — маршрут, C — камера, E — действие рядом со зданием или коллегой.</p>`);
  $('cityNickSave').addEventListener('click', () => { send({ t: 'name', name: $('cityNick').value }); closeSheet(); });
  // Выбор внешности: герой меняется сразу, сохраняется по кнопке. Закрыли без сохранения — вернётся прежняя
  const lookBox = $('cityLook');
  const redraw = () => { lookBox.innerHTML = lookEditorHtml(draft); setPersonLook(S.me, draft); };
  lookBox.addEventListener('click', (ev) => {
    const b = ev.target.closest('[data-part]');
    if (!b) return;
    draft[Number(b.dataset.part)] = Number(b.dataset.opt);
    redraw();
  });
  $('cityLookRandom').addEventListener('click', () => {
    Look.PARTS.forEach((part, i) => { draft[i] = Math.floor(Math.random() * part.options.length); });
    redraw();
  });
  $('cityLookSave').addEventListener('click', () => {
    applyMyLook(draft);
    if (room.api && S.live) room.api.send({ t: 'look', look: S.look }); else toast('Внешность сохранена в этом браузере.');
    S.lookDraft = null;
    closeSheet();
  });
  S.lookDraft = { saved };
  $('cityShowCard').addEventListener('change', (ev) => {
    try { if (ev.target.checked) localStorage.removeItem(HIDE_CARD_KEY); else localStorage.setItem(HIDE_CARD_KEY, '1'); } catch (e) { /* ок */ }
    toast(ev.target.checked ? 'Коллеги увидят, над какой задачей вы работаете.' : 'Название задачи скрыто от коллег.');
  });
  $('cityUrgent').addEventListener('change', (ev) => send({ t: 'urgentOff', off: !ev.target.checked }));
});

function openGps() {
  const items = [];
  if (S.myDesk) items.push(['desk', 'Мой стол в офисе', S.myDesk.desk.seat, S.myDesk.room]);
  if (S.room) items.push(['lift', 'Лифт на этаже', S.room.elevator, S.room]);
  else items.push(['lift', 'Лифт в бизнес-центре', world.places.office.elevator]);
  const o = S.econ && S.econ.owned;
  if (o && o.lot) { const l = lotOf(S.uid || 'me'); items.push(['home', o.house ? 'Мой дом' : 'Мой участок', { x: l.x, z: l.z + 7.5 }]); }
  for (const t of POIS) items.push([t, world.places[t].name, world.places[t].counter || world.places[t].door]);
  openSheet('Куда едем?', items.map(([k, n]) => `
    <div class="city-row"><span class="flex-1 font-medium">${esc(n)}</span>
      <button type="button" class="city-act !w-auto" data-gps="${k}" data-auto="0">Маршрут</button>
      <button type="button" class="city-act is-main !w-auto" data-gps="${k}" data-auto="1">Ехать</button></div>`).join(''));
  $('citySheetBody').querySelectorAll('[data-gps]').forEach((b) => b.addEventListener('click', () => {
    const it = items.find((x) => x[0] === b.dataset.gps);
    startGps(it[2], it[1], b.dataset.auto === '1', it[3] || null);
    closeSheet();
  }));
}
$('cityGps').addEventListener('click', openGps);
$('cityCam').addEventListener('click', cycleCam);
$('cityMode').addEventListener('click', cycleMode);

let gpsLine = null;
/** Маршрут GPS. toRoom — этаж, где цель (null — город). Между этажами и городом — через лифт */
function startGps(to, name, auto = false, toRoom = null) {
  let pts;
  if (S.room && toRoom === S.room) pts = roomRoute(S.room, S.pos, to);
  else if (S.room) { pts = roomRoute(S.room, S.pos, S.room.elevator); name = `лифт, дальше: ${name}`; }
  else if (toRoom) { pts = routeIn(world, S.pos, world.places.office.elevator); name = `лифт, ${Office.floorLabel(toRoom.idx)} «${toRoom.name}»`; }
  else if (S.house && S.level > 0) { pts = [{ x: S.pos.x, z: S.pos.z }, S.house.stairs.top]; name = `лестница, дальше: ${name}`; }
  else if (S.house) {
    // из дома — сначала к двери изнутри, потом наружу
    const h = S.house, inDoor = { x: h.door.x, z: h.z + h.D / 2 - 0.8 };
    pts = [{ x: S.pos.x, z: S.pos.z }, { x: S.pos.x, z: inDoor.z }, inDoor, ...routeIn(world, h.door, to)];
  }
  else pts = routeIn(world, S.pos, to);
  S.gps = { pts: pts.slice(1), name };
  S.autopilot = auto;
  if (gpsLine) scene.remove(gpsLine);
  const gy = S.me ? S.me.position.y : 0;
  const geo = new THREE.BufferGeometry().setFromPoints(pts.map((p) => new THREE.Vector3(p.x, gy + 0.25, p.z)));
  gpsLine = new THREE.Line(geo, new THREE.LineBasicMaterial({ color: 0x3b82f6 }));
  scene.add(gpsLine);
  toast(auto ? `Едем: ${name}` : `Маршрут: ${name}`);
}
/** Зайти в бизнес: сам довести героя от двери до стойки */
function walkInto(pl) {
  if (S.mode !== 'walk') { S.waitingVehicle = S.mode; setVehicle('walk'); }
  startGps(pl.counter, pl.name, true);
}
function arrive() {
  if (gpsLine) { scene.remove(gpsLine); gpsLine = null; }
  toast(`На месте: ${S.gps ? S.gps.name : ''}`);
  S.gps = null; S.autopilot = false;
}

// ---------- этажи-офисы ----------
/** Построить комнаты этажей под вкладки проекта и места тарифа: этажи внутри стеклянной башни */
function buildRooms() {
  const wasIn = S.room ? S.room.idx : -1;
  for (const r of S.rooms) { for (const d of r.desks) setDeskTag(d, ''); r.dispose(); }
  S.rooms = S.floors.map((f, i) => buildRoom(scene, world.walls, i, { name: f.name, seats: S.seats, theme: 'light', tower: world.tower }));
  S.myDesk = null;
  if (wasIn >= 0) { if (S.rooms[wasIn]) goFloor(wasIn, true); else goLobby(); }
}

function teleport(pt) {
  S.pos = { x: pt.x, z: pt.z };
  S.me.position.set(pt.x, floorAt(S.pos, S.level), pt.z);
  S.gps = null; S.autopilot = false;
  if (gpsLine) { scene.remove(gpsLine); gpsLine = null; }
  updateCut();
  showRooms();
  sendPos();
}

/** Видна только комната этажа, где герой: остальные этажи не рисуем */
function showRooms() { for (const r of S.rooms) r.setVisible(S.room === r); }

/** Лифт: выходим у кабины, лицом в этаж */
function liftOut(e) { return { x: e.x + 1.2, z: e.z }; }

function goFloor(i, quiet) {
  const r = S.rooms[i];
  if (!r) return;
  if (S.mode !== 'walk') setVehicle('walk');
  S.room = r;
  S.level = r.level;
  teleport(liftOut(r.elevator));
  S.rot = Math.PI / 2; S.me.rotation.y = S.rot; cam.yaw = S.rot + Math.PI;
  watchScreen(i);
  if (!quiet) toast(`${Office.floorLabel(i)}: ${r.name}`);
  renderPlace(true);
}

function goLobby() {
  const o = world.places.office;
  S.room = null;
  S.level = 0;
  watchScreen(-1);
  teleport(liftOut(o.elevator));
  toast('Этаж 1: лобби и ресепшен');
  renderPlace(true);
}

/** Лестница в коттедже */
function useStairs(level) {
  const h = S.house;
  if (!h || !h.stairs) return;
  S.level = level;
  teleport(level ? h.stairs.top : h.stairs.bottom);
  toast(level ? 'Второй этаж' : 'Первый этаж');
  renderPlace(true);
}

function sitAt(r, d) {
  S.myDesk = { room: r, desk: d };
  teleport(d.seat);
  const sp = sitSpot(d);
  S.me.position.set(sp.x, d.y, sp.z);
  S.rot = Math.PI; S.me.rotation.y = Math.PI;
  openPc();
}

/** Большой экран крупно: картинка того же холста, что висит на стене */
function openScreen() {
  const r = S.room;
  if (!r) return;
  const f = S.floors[r.idx];
  openSheet(`Экран: ${f ? f.name : r.name}`, `<img alt="Доска вкладки на большом экране" class="w-full rounded-xl border border-gray-200 dark:border-gray-800" src="${r.canvas.toDataURL('image/png')}" />
    <p class="mt-3 text-xs text-gray-500">Экран обновляется сам, пока вы на этаже. Менять задачи можно за компьютером на любом свободном столе.</p>`);
}

/** Большой экран этажа: доска этой вкладки, только просмотр. Слушаем задачи, пока стоим на этаже */
function watchScreen(i) {
  if (S.cardsUnsub) { S.cardsUnsub(); S.cardsUnsub = null; }
  clearTimeout(S.screenTimer);
  if (i < 0 || !S.rooms[i]) return;
  const draw = () => {
    const r = S.rooms[i], f = S.floors[i];
    if (!r || !f || S.room !== r) return;
    const columns = ((S.board && S.board.columns) || []).filter((c) => String(c.spaceId || 'default') === f.id);
    r.drawBoard(columns, S.cards);
  };
  if (DEMO) { S.cards = demoCards(); draw(); return; }
  try {
    S.cardsUnsub = db.collection('boards').doc(S.boardId).collection('cards').onSnapshot((snap) => {
      S.cards = snap.docs.map((d) => ({ id: d.id, ...d.data() }));
      clearTimeout(S.screenTimer);
      S.screenTimer = setTimeout(draw, 400);
    }, () => { /* нет доступа — экран останется пустым */ });
  } catch (e) { /* без базы */ }
}

function demoCards() {
  const titles = ['Сверстать лендинг', 'Созвон с клиентом', 'Обновить прайс', 'Пост в Telegram', 'Отчёт за неделю', 'Проверить оплату', 'Макет баннера', 'Ответить на отзывы'];
  const cols = ((S.board && S.board.columns) || []).map((c) => c.id);
  return titles.map((t, i) => ({ id: `d${i}`, title: t, columnId: cols[i % Math.max(1, cols.length)], order: i }));
}

/** Маршрут внутри этажа: по ряду до прохода у восточного окна, вдоль него, по нужному ряду к цели */
function roomRoute(r, from, to) {
  const ax = r.aisleX;
  return [{ x: from.x, z: from.z }, { x: ax, z: from.z }, { x: ax, z: to.z }, { x: to.x, z: to.z }];
}

/** Места тарифа владельца проекта: руководитель + места команды */
async function loadSeats(board) {
  if (DEMO) return 3;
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
function openPc() {
  const f = $('pcFrame');
  const want = boardUrl();
  if (f.dataset.want !== want) { f.dataset.want = want; f.src = want; }
  $('cityPc').classList.remove('hidden');
  $('cityPlace').classList.add('hidden');
  S.atPc = true;
}
function closePc() { $('cityPc').classList.add('hidden'); S.atPc = false; renderPlace(true); }
$('pcClose').addEventListener('click', closePc);
function boardUrl() {
  if (DEMO) return 'index.html';
  const f = S.myDesk ? S.floors[S.myDesk.room.idx] : null;
  return `board.html?b=${encodeURIComponent(S.boardId)}${f ? `&space=${encodeURIComponent(f.id)}` : ''}`;
}
$('pcBoard').addEventListener('click', () => { $('pcFrame').src = boardUrl(); });
$('pcHome').addEventListener('click', () => { $('pcFrame').src = 'index.html'; });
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
  $('cityGate').classList.remove('hidden');
}

// ---------- проект ----------
function enterBoard(boardId, board) {
  S.boardId = boardId;
  S.board = board;
  try { localStorage.setItem('blocko_city_board', boardId); } catch (e) { /* ок */ }
  for (const p of S.people.values()) scene.remove(p.mesh);
  S.people.clear();
  const users = board.users || {};
  for (const uid of membersSorted()) {
    if (uid === S.uid) continue;
    personFor(uid, (users[uid] && users[uid].name) || 'Коллега');
  }
  // Этажи бизнес-центра: по вкладке на этаж, свободные «сдаются в аренду»
  if (S.room) goLobby();
  S.floors = Office.floorsOf(board);
  world.setFloors(Office.facade(S.floors));
  S.seats = Office.seatsFor(null);
  buildRooms();
  loadSeats(board).then((n) => { if (S.boardId === boardId && n !== S.seats) { S.seats = n; buildRooms(); } });
  if (!DEMO) {
    try {
      const list = JSON.parse(localStorage.getItem(BOARDS_KEY) || '[]').filter((x) => typeof x === 'string' && x !== boardId);
      localStorage.setItem(BOARDS_KEY, JSON.stringify([boardId, ...list].slice(0, 5)));
    } catch (e) { /* ок */ }
  }
  if (room.api) room.api.close();
  room.api = DEMO ? demoRoom({ onMessage: onRoom }) : connectRoom({
    base: S.apiBase, boardId, getToken: () => auth.currentUser.getIdToken(), onMessage: onRoom, onStatus: setNet,
  });
  if (DEMO) setNet('on');
  room.api.open();
  pollPresence();
}

async function apiBase() {
  try { const r = await fetch('api-endpoint.json', { cache: 'no-cache' }); const j = await r.json(); return /^https:\/\//.test(j.url || '') ? j.url.replace(/\/+$/, '') : ''; } catch (e) { return ''; }
}

function fillBoards() {
  const sel = $('cityBoard');
  sel.textContent = '';
  for (const b of S.boards) {
    const o = document.createElement('option');
    o.value = b.id; o.textContent = b.data.title || b.data.name || 'Проект';
    sel.appendChild(o);
  }
  sel.value = S.boardId;
}
$('cityBoard').addEventListener('change', (e) => {
  const b = S.boards.find((x) => x.id === e.target.value);
  if (b) enterBoard(b.id, b.data);
});

async function startReal() {
  gate('Загружаю город…');
  S.apiBase = await apiBase();
  auth.onAuthStateChanged(async (user) => {
    if (!user) { gate('Войдите в Blocko, чтобы открыть город своей команды.', [['Войти в Blocko', 'index.html', true], ['Посмотреть демо', 'city.html?demo=1']]); return; }
    S.uid = user.uid;
    S.name = user.displayName || 'Вы';
    try {
      const snap = await db.collection('boards').where('members', 'array-contains', user.uid).get();
      S.boards = snap.docs.map((d) => ({ id: d.id, data: d.data() })).filter((b) => !b.data.isLocal);
    } catch (e) { S.boards = []; }
    if (!S.boards.length) { gate('Город появится, когда у вас будет проект с командой.', [['Открыть Blocko', 'index.html', true]]); return; }
    const want = params.get('board') || (() => { try { return localStorage.getItem('blocko_city_board'); } catch (e) { return null; } })();
    const b = S.boards.find((x) => x.id === want) || S.boards[0];
    const me = (b.data.users || {})[S.uid];
    if (me && me.name) S.name = me.name;
    loadNeeds(); spawnMe(); renderNeeds();
    S.boardId = b.id;
    fillBoards();
    enterBoard(b.id, b.data);
    $('cityGate').classList.add('hidden');
  });
}

function startDemo() {
  $('cityDemo').classList.remove('hidden');
  $('cityDemo').classList.add('flex');
  S.uid = 'me';
  const names = ['Аня', 'Борис', 'Вика', 'Олег', 'Ира', 'Дима', 'Света'];
  const users = { me: { name: 'Вы' } };
  names.forEach((n, i) => { users[`demo${i}`] = { name: n }; });
  const board = {
    title: 'Демо-проект', owner: 'me', members: Object.keys(users), users,
    spaces: [{ id: 'default', name: 'Главная' }, { id: 'mk', name: 'Маркетинг' }],
    columns: [{ id: 'todo', name: 'Сделать' }, { id: 'doing', name: 'В работе' }, { id: 'done', name: 'Готово' }, { id: 'mk1', name: 'Идеи', spaceId: 'mk' }, { id: 'mk2', name: 'Опубликовано', spaceId: 'mk' }],
  };
  S.boards = [{ id: 'demo', data: board }];
  loadNeeds(); spawnMe(); renderNeeds();
  S.boardId = 'demo';
  fillBoards();
  enterBoard('demo', board);
  // Двое «за работой» на разных этажах, одна в кабинете, остальные гуляют или дома — как будет с настоящими коллегами
  const now = Date.now() + 3600 * 1000;
  const pres = { demo0: { lastActive: now, space: 'default', cardTitle: 'Сверстать лендинг' }, demo2: { lastActive: now, space: 'mk', cardTitle: 'Пост в Telegram' }, demo4: { lkAt: now } };
  for (const [id, v] of Object.entries(pres)) { const p = S.people.get(id); if (p) p.pres = v; }
  $('cityGate').classList.add('hidden');
  toast('Демо: блоки и покупки хранятся только в этом браузере.');
}

// ---------- цикл ----------
let last = performance.now(), needsAcc = 0, slowAcc = 0;
function frame(nowPerf) {
  requestAnimationFrame(frame);
  const dt = Math.min(0.05, (nowPerf - last) / 1000);
  last = nowPerf;
  skyDome.position.copy(camera.position);
  if (!S.me) { renderer.render(scene, camera); return; }
  const now = Date.now();
  const t = nowPerf / 1000;
  if (!S.atPc) { updateMe(dt, now); updateCut(); } else animatePerson(S.me, t, 'sit');
  for (const sh of SHOPS) if (sh === S.shop || sh.group.visible) sh.greet(sh === S.shop ? S.pos : null, dt);
  updatePeople(dt, now);
  traffic(t);
  for (const a of world.animated) a(t);
  updateCamera(dt, t);
  needsAcc += dt;
  if (needsAcc > 1) { S.needs = Econ.tickNeeds(S.needs, needsAcc * 1000); needsAcc = 0; renderNeeds(); }
  slowAcc += dt;
  if (slowAcc > 0.4) {
    slowAcc = 0; updateSeating(); renderPlace(false); updateSky(now);
    const inNow = indoors();
    if (S.mode !== 'walk' && inNow) { S.waitingVehicle = S.mode; setVehicle('walk'); toast('Транспорт оставили у входа.'); }
    else if (S.waitingVehicle && !inNow && S.wasIndoors) {
      // вышли на улицу — транспорт снова под рукой (если он ещё ваш)
      if (modesAvailable().includes(S.waitingVehicle)) setVehicle(S.waitingVehicle);
      S.waitingVehicle = null;
    }
    S.wasIndoors = inNow;
  }
  renderer.render(scene, camera);
}

// Экономия: вкладка скрыта больше минуты — отключаемся от комнаты; вернулись — подключаемся
let hiddenTimer = null;
document.addEventListener('visibilitychange', () => {
  if (document.hidden) {
    saveNeeds();
    hiddenTimer = setTimeout(() => { if (room.api && !DEMO) { room.api.close(); setNet('off', 'Город на паузе, пока вкладка скрыта.'); S.paused = true; } }, 60000);
  } else {
    clearTimeout(hiddenTimer);
    last = performance.now();
    if (S.paused && room.api) { S.paused = false; room.api.open(); }
    pollPresence();
  }
});
addEventListener('pagehide', saveNeeds);
setInterval(saveNeeds, 10000);
setInterval(pollPresence, 60000);

updateSky(Date.now());
icons();
requestAnimationFrame(frame);
if (DEMO) startDemo(); else startReal();
