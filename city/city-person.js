// Герой Blocko City: фигура человека, внешность, походка и позы.
// Внешность (кожа, причёска, одежда) — city-look.js; здесь только модель и анимация.
// Геометрия общая для всех людей, материалы общие по цвету: так много людей стоят дёшево.
import { THREE, labelSprite, hashStr } from './city-kit.js';

const Look = window.BlockoCityLook;

// ---------- общие заготовки ----------
const G = {
  chest: new THREE.CapsuleGeometry(0.27, 0.36, 4, 12),
  hips: new THREE.CapsuleGeometry(0.2, 0.22, 4, 10),
  neck: new THREE.CylinderGeometry(0.085, 0.1, 0.16, 10),
  head: new THREE.SphereGeometry(0.25, 20, 16),
  ear: new THREE.SphereGeometry(0.055, 8, 6),
  nose: new THREE.SphereGeometry(0.04, 8, 6),
  eye: new THREE.SphereGeometry(0.034, 8, 6),
  pupil: new THREE.SphereGeometry(0.02, 6, 4),
  brow: new THREE.BoxGeometry(0.09, 0.018, 0.02),
  mouth: new THREE.BoxGeometry(0.08, 0.016, 0.02),
  upperArm: new THREE.CapsuleGeometry(0.085, 0.24, 4, 10),
  foreArm: new THREE.CapsuleGeometry(0.072, 0.22, 4, 10),
  hand: new THREE.SphereGeometry(0.075, 10, 8),
  thigh: new THREE.CapsuleGeometry(0.11, 0.3, 4, 10),
  shin: new THREE.CapsuleGeometry(0.095, 0.3, 4, 10),
  shoe: new THREE.BoxGeometry(0.17, 0.12, 0.32),
  sole: new THREE.BoxGeometry(0.18, 0.04, 0.34),
  hairCap: new THREE.SphereGeometry(0.27, 20, 12, 0, Math.PI * 2, 0, Math.PI * 0.55),
  hairBuzz: new THREE.SphereGeometry(0.258, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
  hairBack: new THREE.CapsuleGeometry(0.2, 0.3, 4, 10),
  bun: new THREE.SphereGeometry(0.11, 10, 8),
  tail: new THREE.CapsuleGeometry(0.065, 0.3, 4, 8),
  curl: new THREE.IcosahedronGeometry(0.1, 0),
  collar: new THREE.BoxGeometry(0.12, 0.05, 0.1),
  button: new THREE.SphereGeometry(0.018, 6, 4),
  hood: new THREE.TorusGeometry(0.17, 0.065, 6, 14, Math.PI),
  pocket: new THREE.BoxGeometry(0.3, 0.12, 0.04),
  lapel: new THREE.BoxGeometry(0.08, 0.34, 0.03),
  vee: new THREE.ConeGeometry(0.11, 0.26, 3),
  belt: new THREE.TorusGeometry(0.2, 0.025, 4, 18),
  lens: new THREE.TorusGeometry(0.055, 0.012, 6, 14),
  bridge: new THREE.BoxGeometry(0.06, 0.012, 0.012),
  band: new THREE.TorusGeometry(0.275, 0.022, 6, 18, Math.PI),
  cup: new THREE.CylinderGeometry(0.075, 0.075, 0.06, 12),
  capTop: new THREE.SphereGeometry(0.275, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.5),
  visor: new THREE.CylinderGeometry(0.2, 0.2, 0.025, 14, 1, false, -Math.PI / 2, Math.PI),
  beard: new THREE.SphereGeometry(0.2, 14, 10, 0, Math.PI * 2, Math.PI * 0.5, Math.PI * 0.4),
  shadow: new THREE.CircleGeometry(0.45, 18),
};
const mats = new Map();
function mat(color, extra) {
  const key = `${color}|${extra ? JSON.stringify(extra) : ''}`;
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.78, metalness: 0.02, ...(extra || {}) }));
  return mats.get(key);
}
const M = {
  eye: mat('#ffffff', { roughness: 0.4 }), pupil: mat('#1c1917', { roughness: 0.3 }), mouth: mat('#9f4f45'),
  sole: mat('#e7e5e4'), metal: mat('#27272a', { metalness: 0.5, roughness: 0.35 }), shirt: mat('#f8fafc'),
  shadow: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.18, depthWrite: false }),
};
const shade = (hex, k) => `#${new THREE.Color(hex).multiplyScalar(k).getHexString()}`;

function part(geo, material, x = 0, y = 0, z = 0, cast = true) {
  const m = new THREE.Mesh(geo, material);
  m.position.set(x, y, z);
  m.castShadow = cast;
  return m;
}
function pivot(x, y, z) { const g = new THREE.Group(); g.position.set(x, y, z); return g; }

/** Фигура по внешности. Возвращает группу и суставы для анимации */
function buildRig(look) {
  const d = Look.describe(look);
  const skin = mat(d.skin), hairM = mat(d.hairColor, { roughness: 0.9 }), top = mat(d.topColor), bottom = mat(d.bottomColor), shoes = mat(d.shoesColor, { roughness: 0.6 });
  const sleeve = d.top === 'tee' ? skin : top;
  const rig = new THREE.Group();
  const pelvis = pivot(0, 0.98, 0); rig.add(pelvis);
  pelvis.add(part(G.hips, bottom, 0, 0.02, 0));
  const belt = part(G.belt, mat(shade(d.bottomColor, 0.45)), 0, 0.17, 0, false); belt.rotation.x = Math.PI / 2; belt.scale.set(1.15, 0.8, 1); pelvis.add(belt);

  // Корпус и одежда
  const spine = pivot(0, 0.12, 0); pelvis.add(spine);
  const chest = part(G.chest, top, 0, 0.3, 0); chest.scale.set(1.2, 1, 0.78); spine.add(chest);
  if (d.top === 'shirt') {
    for (const sx of [-1, 1]) { const col = part(G.collar, M.shirt, sx * 0.07, 0.6, 0.12, false); col.rotation.z = sx * 0.5; spine.add(col); }
    for (let i = 0; i < 4; i++) spine.add(part(G.button, M.shirt, 0, 0.5 - i * 0.11, 0.215, false));
  } else if (d.top === 'hoodie') {
    const hood = part(G.hood, top, 0, 0.6, -0.1, false); hood.rotation.x = -0.4; spine.add(hood);
    spine.add(part(G.pocket, mat(shade(d.topColor, 0.85)), 0, 0.16, 0.2, false));
  } else if (d.top === 'blazer') {
    const vee = part(G.vee, M.shirt, 0, 0.45, 0.17, false); vee.rotation.x = Math.PI; vee.scale.z = 0.4; spine.add(vee);
    for (const sx of [-1, 1]) { const lp = part(G.lapel, mat(shade(d.topColor, 0.75)), sx * 0.08, 0.42, 0.205, false); lp.rotation.z = sx * 0.35; spine.add(lp); }
    spine.add(part(G.button, M.metal, 0, 0.2, 0.215, false));
  }

  // Голова
  spine.add(part(G.neck, skin, 0, 0.66, 0));
  const head = pivot(0, 0.94, 0); spine.add(head);
  const skull = part(G.head, skin); skull.scale.set(0.94, 1.06, 1); head.add(skull);
  for (const sx of [-1, 1]) {
    head.add(part(G.ear, skin, sx * 0.235, 0, 0, false));
    head.add(part(G.eye, M.eye, sx * 0.085, 0.03, 0.21, false));
    head.add(part(G.pupil, M.pupil, sx * 0.085, 0.03, 0.238, false));
    const brow = part(G.brow, hairM, sx * 0.085, 0.1, 0.225, false); brow.rotation.z = sx * -0.12; head.add(brow);
  }
  head.add(part(G.nose, mat(shade(d.skin, 0.92)), 0, -0.03, 0.245, false));
  head.add(part(G.mouth, M.mouth, 0, -0.11, 0.222, false));
  hairFor(head, d.hair, hairM, d.extra === 'cap');
  extraFor(head, d.extra, hairM, top);

  // Руки: плечо → локоть → кисть
  const arms = [-1, 1].map((sx) => {
    const sh = pivot(sx * 0.36, 0.56, 0); spine.add(sh);
    sh.add(part(G.upperArm, d.top === 'tee' ? top : sleeve, 0, -0.17, 0));
    if (d.top === 'tee') { const bare = part(G.upperArm, skin, 0, -0.27, 0); bare.scale.set(0.92, 0.45, 0.92); sh.add(bare); }
    const el = pivot(0, -0.36, 0); sh.add(el);
    el.add(part(G.foreArm, sleeve, 0, -0.15, 0));
    el.add(part(G.hand, skin, 0, -0.33, 0.01));
    sh.rotation.z = sx * 0.08;
    return { sh, el };
  });

  // Ноги: бедро → колено → стопа
  const legs = [-1, 1].map((sx) => {
    const hip = pivot(sx * 0.13, 0.98, 0); rig.add(hip);
    hip.add(part(G.thigh, bottom, 0, -0.22, 0));
    const knee = pivot(0, -0.48, 0); hip.add(knee);
    knee.add(part(G.shin, bottom, 0, -0.2, 0));
    knee.add(part(G.shoe, shoes, 0, -0.44, 0.06));
    knee.add(part(G.sole, M.sole, 0, -0.5, 0.06, false));
    return { hip, knee };
  });

  const blob = new THREE.Mesh(G.shadow, M.shadow); blob.rotation.x = -Math.PI / 2; blob.position.y = 0.02; rig.add(blob);
  return { rig, pelvis, spine, head, chest, arms, legs, blob };
}

function hairFor(head, style, m, underCap) {
  if (style === 'bald') return;
  if (style === 'buzz') { const b = part(G.hairBuzz, m, 0, 0.02, -0.01, false); b.rotation.x = -0.25; head.add(b); return; }
  const cap = part(G.hairCap, m, 0, 0.035, -0.015, false); cap.rotation.x = -0.3; cap.scale.set(1, underCap ? 0.9 : 1.02, 1.02); head.add(cap);
  if (style === 'bob' || style === 'long') {
    const back = part(G.hairBack, m, 0, style === 'long' ? -0.2 : -0.06, -0.1, false);
    back.scale.set(1.25, style === 'long' ? 1.15 : 0.6, 0.75); head.add(back);
    for (const sx of [-1, 1]) { const side = part(G.hairBack, m, sx * 0.2, style === 'long' ? -0.18 : -0.05, 0.02, false); side.scale.set(0.35, style === 'long' ? 1 : 0.55, 0.6); head.add(side); }
  } else if (style === 'bun') head.add(part(G.bun, m, 0, 0.24, -0.14, false));
  else if (style === 'ponytail') { const t = part(G.tail, m, 0, -0.08, -0.3, false); t.rotation.x = 0.35; head.add(t); head.add(part(G.bun, m, 0, 0.1, -0.25, false)); }
  else if (style === 'curly') {
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      head.add(part(G.curl, m, Math.cos(a) * 0.2, 0.12 + (i % 3) * 0.05, Math.sin(a) * 0.17 - 0.03, false));
    }
    head.add(part(G.curl, m, 0, 0.27, 0, false));
  } else {
    // короткая: чёлка сбоку
    const fringe = part(G.hairBack, m, -0.06, 0.17, 0.15, false); fringe.scale.set(0.8, 0.28, 0.35); fringe.rotation.z = 1.2; head.add(fringe);
  }
}

function extraFor(head, extra, hairM, top) {
  if (extra === 'glasses') {
    for (const sx of [-1, 1]) head.add(part(G.lens, M.metal, sx * 0.085, 0.03, 0.245, false));
    head.add(part(G.bridge, M.metal, 0, 0.035, 0.25, false));
  } else if (extra === 'headphones') {
    const b = part(G.band, M.metal, 0, 0.02, 0, false); b.rotation.z = 0; head.add(b);
    for (const sx of [-1, 1]) { const c = part(G.cup, M.metal, sx * 0.26, 0, 0, false); c.rotation.z = Math.PI / 2; head.add(c); }
  } else if (extra === 'cap') {
    const c = part(G.capTop, top, 0, 0.05, 0, false); c.scale.set(1, 0.85, 1); head.add(c);
    const v = part(G.visor, top, 0, 0.07, 0.12, false); head.add(v);
  } else if (extra === 'beard') {
    const b = part(G.beard, hairM, 0, 0.01, 0.03, false); b.scale.set(1.05, 1.1, 1.05); head.add(b);
  }
}

// ---------- публичные функции ----------
/** Человек: id задаёт внешность по умолчанию, look — выбранную (8 чисел) */
export function makePerson(id, name, look) {
  const g = new THREE.Group();
  g.userData.id = id || 'x';
  g.userData.phase = (hashStr(g.userData.id) % 628) / 100;
  setPersonLook(g, look);
  if (name) setPersonName(g, name);
  return g;
}

export function setPersonLook(g, look) {
  const norm = Look.normLook(look, g.userData.id);
  const key = norm.join(',');
  if (g.userData.lookKey === key) return;
  const old = g.userData.parts;
  const r = buildRig(norm);
  if (old) { g.remove(old.rig); r.rig.visible = old.rig.visible; r.rig.position.copy(old.rig.position); }
  g.add(r.rig);
  g.userData.parts = r;
  g.userData.lookKey = key;
  g.userData.look = norm;
  g.userData.pose = '';
}

export function setPersonName(g, name) {
  if (g.userData.label) { g.remove(g.userData.label); g.userData.label.material.map.dispose(); }
  const l = labelSprite(name, { size: 24, scale: 0.6 });
  l.position.y = 2.75;
  g.add(l);
  g.userData.label = l;
}

/**
 * Анимация: state — 'idle' (стоит), 'walk' (идёт), 'sit' (сидит за столом), 'bike' (едет на велосипеде).
 * Вызывать каждый кадр; t — секунды.
 */
export function animatePerson(g, t, state = 'idle') {
  const P = g.userData.parts;
  if (!P) return;
  const ph = t * 8.5 + (g.userData.phase || 0);
  const s = Math.sin(ph), c = Math.cos(ph);
  const [L, R] = P.legs, [AL, AR] = P.arms;
  let pelvisY = 0.98, lean = 0, sway = 0;
  P.chest.scale.y = 1;
  if (state === 'walk') {
    L.hip.rotation.x = s * 0.6; R.hip.rotation.x = -s * 0.6;
    L.knee.rotation.x = Math.max(0, -c) * 0.8; R.knee.rotation.x = Math.max(0, c) * 0.8;
    AL.sh.rotation.x = -s * 0.5; AR.sh.rotation.x = s * 0.5;
    AL.el.rotation.x = -0.25 - Math.max(0, s) * 0.3; AR.el.rotation.x = -0.25 - Math.max(0, -s) * 0.3;
    pelvisY += Math.abs(c) * 0.045; lean = 0.06; sway = s * 0.06;
  } else if (state === 'sit' || state === 'bike') {
    const pedal = state === 'bike' ? s * 0.45 : 0;
    L.hip.rotation.x = -1.45 + pedal; R.hip.rotation.x = -1.45 - pedal;
    L.knee.rotation.x = 1.45 - pedal * 0.8; R.knee.rotation.x = 1.45 + pedal * 0.8;
    // руки на клавиатуре или на руле
    AL.sh.rotation.x = -0.75 + (state === 'sit' ? Math.sin(t * 9) * 0.03 : 0); AR.sh.rotation.x = -0.75 + (state === 'sit' ? Math.cos(t * 11) * 0.03 : 0);
    AL.el.rotation.x = -0.85; AR.el.rotation.x = -0.85;
    pelvisY = state === 'bike' ? 1.15 : 0.62; lean = state === 'bike' ? 0.25 : 0.05;
  } else {
    // стоит и дышит
    const br = Math.sin(t * 2.2 + (g.userData.phase || 0)) * 0.012;
    L.hip.rotation.x = 0; R.hip.rotation.x = 0; L.knee.rotation.x = 0; R.knee.rotation.x = 0;
    AL.sh.rotation.x = br * 2; AR.sh.rotation.x = br * 2; AL.el.rotation.x = -0.12; AR.el.rotation.x = -0.12;
    P.chest.scale.y = 1 + br;
  }
  P.pelvis.position.y = pelvisY;
  for (const leg of P.legs) leg.hip.position.y = pelvisY;
  P.spine.rotation.x = lean;
  P.spine.rotation.y = sway;
  P.head.rotation.y = -sway * 0.6;
  P.blob.visible = state !== 'bike';
}

/** Совместимость: шаг походки */
export const animateWalk = (g, t, moving) => animatePerson(g, t, moving ? 'walk' : 'idle');

/** Спрятать фигуру (например, когда герой в машине) */
export function setPersonVisible(g, on) {
  if (g.userData.parts) g.userData.parts.rig.visible = on;
}
