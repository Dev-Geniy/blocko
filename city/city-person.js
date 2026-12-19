// Герой Blocko City: милый мультяшный человечек (большая голова, большие глаза), внешность, походка и позы.
// Внешность (кожа, причёска, одежда) — city-look.js; здесь только модель и анимация.
//
// Экономно: каждая часть тела (голова, корпус, плечо, предплечье, бедро, голень) собирается
// в одну сетку на материал, а готовые сетки общие у всех людей с одинаковой внешностью.
// Так у человека около 25 сеток вместо сотни деталей, и толпа рисуется быстро.
import { THREE, labelSprite, hashStr } from './city-kit.js';

const Look = window.BlockoCityLook;

// ---------- размеры фигуры ----------
const PELVIS_Y = 0.62; // высота таза стоя
const HEAD_R = 0.42; // радиус головы: голова почти в треть роста, как у мультяшных героев
const HEAD_S = [1, 0.94, 0.93];
const EYE_Y = -0.03, EYE_X = 0.155;
export const PERSON_HEIGHT = 2.15;
const ANKLE = 0.22; // щиколотка: столько ниже колена

// ---------- общие заготовки (единичные формы, размер задаёт масштаб) ----------
const G = {
  ballHi: new THREE.SphereGeometry(1, 36, 26), // голова и глаза: крупно в кадре, нужна гладкость
  ball: new THREE.SphereGeometry(1, 22, 16),
  ballLo: new THREE.SphereGeometry(1, 12, 9),
  cap: (r, end) => new THREE.SphereGeometry(r, 32, 18, 0, Math.PI * 2, 0, Math.PI * end),
  capsule: (r, len) => new THREE.CapsuleGeometry(r, len, 7, 18),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 18),
  cone: new THREE.ConeGeometry(1, 1, 16),
  cube: new THREE.BoxGeometry(1, 1, 1),
  ring: (r, tube, arc = Math.PI * 2) => new THREE.TorusGeometry(r, tube, 6, 22, arc),
  shadow: new THREE.PlaneGeometry(1.15, 1.15),
};
/** Рот «D»: нижняя половина овала, верх — мягкая дуга вниз (уголки приподняты) */
function mouthGeo() {
  const w = 0.072, h = 0.054, s = new THREE.Shape();
  s.moveTo(-w, 0);
  for (let k = 1; k <= 18; k++) { const a = Math.PI + (k / 18) * Math.PI; s.lineTo(Math.cos(a) * w, Math.sin(a) * h); }
  s.quadraticCurveTo(0, -0.016, -w, 0);
  return new THREE.ExtrudeGeometry(s, { depth: 0.01, bevelEnabled: false, curveSegments: 10 });
}
/** Язычок в нижней части рта */
function tongueGeo() {
  const s = new THREE.Shape();
  s.absellipse(0, 0, 0.038, 0.018, 0, Math.PI * 2, false, 0);
  return new THREE.ExtrudeGeometry(s, { depth: 0.003, bevelEnabled: false, curveSegments: 14 });
}
const geoCache = new Map();
const once = (key, make) => { if (!geoCache.has(key)) geoCache.set(key, make()); return geoCache.get(key); };

// На компьютере — «тканевые» материалы с мягким отливом, на телефоне — простые и быстрые
const HQ = typeof matchMedia !== 'function' || !matchMedia('(pointer: coarse)').matches;
// круглое пятно под ногами — только когда настоящие тени выключены (настройка графики)
let BLOB = !HQ;
export function setBlobShadows(on) { BLOB = !!on; }

/** Мелкое плетение ткани: рельеф и неровный блеск, без картинок */
function weave() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  if (!x) return null;
  x.fillStyle = '#808080'; x.fillRect(0, 0, 64, 64);
  for (let i = 0; i < 64; i += 4) {
    x.fillStyle = 'rgba(255,255,255,0.18)'; x.fillRect(0, i, 64, 2);
    x.fillStyle = 'rgba(0,0,0,0.14)'; x.fillRect(i, 0, 2, 64);
  }
  for (let k = 0; k < 220; k++) { x.fillStyle = `rgba(${k % 2 ? 255 : 0},${k % 2 ? 255 : 0},${k % 2 ? 255 : 0},0.07)`; x.fillRect((k * 37) % 64, (k * 53) % 64, 1, 1); }
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(5, 5);
  return t;
}
const WEAVE = HQ ? weave() : null;

const mats = new Map();
/**
 * Материал героя. kind: cloth — ткань (плетение, мягкий отлив), skin — кожа (тёплый подсвет по краю),
 * hair — волосы (блик), gloss — глаза (влажный блеск). Без kind — обычный пластик.
 */
function mat(color, extra, kind = '') {
  const key = `${color}|${extra ? JSON.stringify(extra) : ''}|${kind}`;
  if (mats.has(key)) return mats.get(key);
  const base = { color, roughness: 0.62, metalness: 0.02, ...(extra || {}) };
  let m;
  if (HQ && kind) {
    const c = new THREE.Color(color);
    const phys = { ...base };
    if (kind === 'cloth') Object.assign(phys, { sheen: 0.7, sheenRoughness: 0.75, sheenColor: c.clone().lerp(new THREE.Color(0xffffff), 0.35), roughness: Math.max(base.roughness, 0.7), bumpMap: WEAVE, bumpScale: 0.35 });
    if (kind === 'skin') Object.assign(phys, { sheen: 0.35, sheenRoughness: 0.5, sheenColor: new THREE.Color(0xffb4a0), roughness: 0.5 });
    if (kind === 'hair') Object.assign(phys, { sheen: 0.6, sheenRoughness: 0.35, sheenColor: c.clone().lerp(new THREE.Color(0xffffff), 0.5), clearcoat: 0.25, clearcoatRoughness: 0.35, roughness: 0.48 });
    if (kind === 'gloss') Object.assign(phys, { clearcoat: 1, clearcoatRoughness: 0.04 });
    m = new THREE.MeshPhysicalMaterial(phys);
  } else m = new THREE.MeshStandardMaterial(base);
  mats.set(key, m);
  return m;
}
/** Мягкая круглая тень под ногами: густая в центре, тает к краю */
function softShadow() {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const x = c.getContext('2d');
  if (!x) return null;
  const g = x.createRadialGradient(32, 32, 2, 32, 32, 31);
  g.addColorStop(0, 'rgba(0,0,0,0.55)'); g.addColorStop(0.55, 'rgba(0,0,0,0.25)'); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}
const M = {
  eye: mat('#ffffff', { roughness: 0.25 }, 'gloss'), pupil: mat('#0b0b0f', { roughness: 0.15 }, 'gloss'), shine: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  mouth: mat('#5b1a24', { roughness: 0.55 }), mouthF: mat('#7a1d38', { roughness: 0.5 }), tongue: mat('#f0788f', { roughness: 0.45 }, 'gloss'), sole: mat('#f5f5f4'), metal: mat('#1f2937', { metalness: 0.55, roughness: 0.3 }), shirt: mat('#f8fafc', null, 'cloth'),
  lens: mat('#0b1220', { metalness: 0.6, roughness: 0.08 }), lace: mat('#fafafa'), gold: mat('#d4a017', { metalness: 0.7, roughness: 0.3 }),
  leather: mat('#7c4a24', { roughness: 0.45 }),
  shadow: new THREE.MeshBasicMaterial({ color: 0x000000, map: softShadow(), transparent: true, opacity: 0.85, depthWrite: false }),
};
const col = (hex) => new THREE.Color(hex);
const shade = (hex, k) => `#${col(hex).multiplyScalar(k).getHexString()}`;
const mix = (a, b, t) => `#${col(a).lerp(col(b), t).getHexString()}`;
const lum = (hex) => { const c = col(hex); return 0.3 * c.r + 0.59 * c.g + 0.11 * c.b; };

// Цвет глаз по цвету волос: тёмные волосы — карие, светлые — голубые, рыжие — зелёные
const IRIS = { '#1f1a17': '#4a2c17', '#3b2619': '#5b3a1e', '#6b3f22': '#6b4423', '#9a7650': '#4b6b8a', '#e1c27a': '#3d7cc9', '#b5532a': '#4f7a3a', '#c9c9c9': '#5b6b7a', '#3b82f6': '#2563eb' };

// ---------- сборка части тела из деталей ----------
const _m = new THREE.Matrix4(), _q = new THREE.Quaternion(), _e = new THREE.Euler(), _p = new THREE.Vector3(), _s = new THREE.Vector3();

/** Набор деталей одной части тела: позже склеивается в одну сетку на материал */
function seg() {
  const items = [];
  return {
    items,
    add(geo, material, [x = 0, y = 0, z = 0] = [], [rx = 0, ry = 0, rz = 0] = [], s = 1) {
      const [sx, sy, sz] = Array.isArray(s) ? s : [s, s, s];
      _m.compose(_p.set(x, y, z), _q.setFromEuler(_e.set(rx, ry, rz)), _s.set(sx, sy, sz));
      items.push({ geo, material, matrix: _m.clone() });
    },
  };
}

/** Склеить детали: одна геометрия на материал */
function merge(items) {
  const byMat = new Map();
  for (const it of items) { if (!byMat.has(it.material)) byMat.set(it.material, []); byMat.get(it.material).push(it); }
  const out = [];
  for (const [material, list] of byMat) {
    let nPos = 0, nIdx = 0;
    const parts = list.map((it) => {
      const g = it.geo.index ? it.geo : indexed(it.geo);
      nPos += g.attributes.position.count; nIdx += g.index.count;
      return { g, matrix: it.matrix };
    });
    const pos = new Float32Array(nPos * 3), nor = new Float32Array(nPos * 3), uv = new Float32Array(nPos * 2);
    const idx = nPos > 65535 ? new Uint32Array(nIdx) : new Uint16Array(nIdx);
    let vo = 0, io = 0;
    const v = new THREE.Vector3(), nm = new THREE.Matrix3();
    for (const { g, matrix } of parts) {
      nm.getNormalMatrix(matrix);
      const P = g.attributes.position, N = g.attributes.normal, U = g.attributes.uv;
      for (let i = 0; i < P.count; i++) {
        v.fromBufferAttribute(P, i).applyMatrix4(matrix); pos.set([v.x, v.y, v.z], (vo + i) * 3);
        v.fromBufferAttribute(N, i).applyMatrix3(nm).normalize(); nor.set([v.x, v.y, v.z], (vo + i) * 3);
        if (U) uv.set([U.getX(i), U.getY(i)], (vo + i) * 2);
      }
      const I = g.index;
      for (let i = 0; i < I.count; i++) idx[io + i] = I.getX(i) + vo;
      vo += P.count; io += I.count;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
    geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
    geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
    geo.setIndex(new THREE.BufferAttribute(idx, 1));
    geo.computeBoundingSphere();
    out.push({ geo, material });
  }
  return out;
}
function indexed(g) {
  const n = g.attributes.position.count;
  const copy = g.clone();
  copy.setIndex(Array.from({ length: n }, (_, i) => i));
  return copy;
}

// точка на лице: z передней поверхности головы над (x, y)
const faceZ = (x, y) => HEAD_S[2] * Math.sqrt(Math.max(0, HEAD_R * HEAD_R - x * x - (y / HEAD_S[1]) ** 2));
// точка на груди (корпус — капсула радиуса 0.23 с центром на высоте 0.3 от поясницы)
const chestZ = (y) => 0.86 * Math.sqrt(Math.max(0, 0.0529 - Math.max(0, Math.abs(y - 0.3) - 0.1) ** 2));

// ---------- шаблон фигуры по внешности (общий для одинаковых внешностей) ----------
const templates = new Map();

function template(look) {
  const key = look.join(',');
  if (templates.has(key)) return templates.get(key);
  const d = Look.describe(look);
  const S = {
    pelvis: seg(), spine: seg(), head: seg(), eyes: seg(),
    upperL: seg(), upperR: seg(), lowerL: seg(), lowerR: seg(), thighL: seg(), thighR: seg(), shinL: seg(), shinR: seg(), footL: seg(), footR: seg(),
  };
  const skin = mat(d.skin, { roughness: 0.55 }, 'skin');
  const skinDark = mat(shade(d.skin, 0.9), { roughness: 0.55 }, 'skin');
  const blush = mat(mix(d.skin, '#ff7a8a', 0.45), { roughness: 0.8 });
  const hairM = mat(d.hairColor, { roughness: 0.5 }, 'hair');
  const hairHi = mat(shade(d.hairColor, 1.25), { roughness: 0.45 }, 'hair');
  const top = mat(d.topColor, null, 'cloth'), topDark = mat(shade(d.topColor, 0.72), null, 'cloth'), topTrim = mat(shade(d.topColor, 0.85), null, 'cloth');
  const bottom = mat(d.bottomColor, null, 'cloth'), bottomDark = mat(shade(d.bottomColor, 0.8), null, 'cloth');
  const shoes = mat(d.shoesColor, { roughness: 0.32 }, 'gloss');
  const tieColor = lum(d.topColor) > 0.55 ? '#1e3a8a' : (d.topColor === '#dc2626' ? '#111827' : '#b91c1c');
  const longSleeve = d.top !== 'tee' && d.top !== 'polo';
  const jacket = ['blazer', 'suit', 'vest', 'coat'].includes(d.top);
  const fem = d.body === 'f'; // женская фигура: плечи уже, бёдра шире, ресницы и губы ярче

  // ----- таз и брюки -----
  S.pelvis.add(once('hips', () => G.capsule(0.2, 0.08)), d.top === 'coat' ? top : bottom, [0, 0.02, 0], [], fem ? [1.3, 1, 0.96] : [1.17, 1, 0.92]); // бёдра чуть уже: брюки не «пузырём» над ногами
  if (d.top !== 'hoodie' && d.top !== 'coat') {
    S.pelvis.add(once('belt', () => G.ring(0.21, 0.03)), mat(shade(d.bottomColor, 0.4), { roughness: 0.4 }), [0, 0.16, 0], [Math.PI / 2, 0, 0], [1.2, 0.92, 1]);
    S.pelvis.add(G.cube, M.gold, [0, 0.16, 0.235], [], [0.06, 0.045, 0.02]);
  }
  if (d.top === 'coat') {
    // полы пальто до середины бедра
    // полы пальто до середины бедра: чуть расширяются книзу, спереди видна линия запаха
    S.pelvis.add(once('coatSkirt', () => new THREE.CylinderGeometry(0.255, 0.29, 0.34, 20, 1, true)), mat(d.topColor, { side: THREE.DoubleSide }, 'cloth'), [0, -0.09, 0], [], [1.12, 1, 0.92]);
    S.pelvis.add(G.cube, topDark, [0.04, -0.1, 0.262], [0.11, 0, 0], [0.012, 0.33, 0.012]); // край запаха
    S.pelvis.add(once('coatHem', () => new THREE.CylinderGeometry(0.292, 0.292, 0.03, 20, 1, true)), mat(shade(d.topColor, 0.72), { side: THREE.DoubleSide }, 'cloth'), [0, -0.245, 0], [], [1.12, 1, 0.92]);
    for (const sx of [-1, 1]) S.pelvis.add(G.ballLo, M.metal, [sx * 0.07, 0.04, 0.27], [], 0.018);
  }

  // ----- корпус и одежда -----
  const sp = S.spine;
  sp.add(once('chest', () => G.capsule(0.23, 0.2)), top, [0, 0.3, 0], [], fem ? [1.06, 1, 0.86] : [1.18, 1, 0.86]);
  for (const sx of [-1, 1]) sp.add(G.ball, top, [sx * (fem ? 0.245 : 0.28), 0.5, 0], [], fem ? [0.085, 0.078, 0.085] : [0.095, 0.085, 0.095]); // круглые плечи
  sp.add(G.cyl, skin, [0, 0.66, 0], [], [0.075, 0.14, 0.075]);
  const fz = (y) => chestZ(y) + 0.005;
  if (d.top === 'tee' || d.top === 'polo') {
    sp.add(once('neckRing', () => G.ring(0.1, 0.022)), topTrim, [0, 0.61, 0.01], [Math.PI / 2 - 0.25, 0, 0], [1, 1.05, 1]);
    if (d.top === 'polo') {
      for (const sx of [-1, 1]) sp.add(G.cube, topTrim, [sx * 0.065, 0.6, fz(0.6) - 0.01], [-0.3, 0, sx * 0.55], [0.11, 0.05, 0.02]);
      sp.add(G.cube, topTrim, [0, 0.5, fz(0.5)], [], [0.04, 0.16, 0.012]);
      for (const by of [0.54, 0.46]) sp.add(G.ballLo, M.shirt, [0, by, fz(by) + 0.008], [], 0.012);
    } else {
      // принт на груди
      sp.add(once('printDisc', () => new THREE.CylinderGeometry(1, 1, 1, 20)), mat(lum(d.topColor) > 0.6 ? '#2563eb' : '#f8fafc'), [0, 0.4, fz(0.4) - 0.002], [Math.PI / 2, 0, 0], [0.065, 0.01, 0.065]);
    }
  } else if (d.top === 'shirt') {
    for (const sx of [-1, 1]) sp.add(G.cube, topTrim, [sx * 0.07, 0.6, fz(0.6) - 0.005], [-0.35, 0, sx * 0.6], [0.12, 0.055, 0.02]);
    sp.add(G.cube, topTrim, [0, 0.36, fz(0.36)], [], [0.035, 0.42, 0.01]);
    for (let i = 0; i < 4; i++) { const by = 0.52 - i * 0.11; sp.add(G.ballLo, M.shirt, [0, by, fz(by) + 0.008], [], 0.013); }
    for (const sx of [-1, 1]) sp.add(G.cube, topTrim, [sx * 0.15, 0.44, fz(0.44)], [0, sx * 0.25, 0], [0.09, 0.07, 0.012]); // кармашки
  } else if (d.top === 'hoodie') {
    sp.add(once('hood', () => G.ring(0.15, 0.075, Math.PI * 1.3)), top, [0, 0.62, -0.08], [-0.5, 0, -Math.PI * 0.15], [1.1, 1, 1.3]);
    for (const sx of [-1, 1]) {
      sp.add(G.cyl, M.lace, [sx * 0.05, 0.5, fz(0.5) + 0.01], [], [0.009, 0.16, 0.009]);
      sp.add(G.ballLo, M.lace, [sx * 0.05, 0.41, fz(0.41) + 0.012], [], 0.016);
    }
    sp.add(G.cube, topTrim, [0, 0.16, fz(0.16) + 0.005], [], [0.32, 0.14, 0.02]); // карман-кенгуру
    sp.add(once('hem', () => new THREE.CylinderGeometry(0.224, 0.216, 0.07, 22)), topTrim, [0, 0.02, 0], [], [1.17, 1, 0.9]); // резинка по низу: вровень с корпусом, не «юбкой»
  } else if (jacket) {
    // рубашка в вырезе, лацканы, пуговицы, платок в кармане
    const open = d.top === 'vest' ? 0.13 : 0.1;
    sp.add(once('vee', () => new THREE.ConeGeometry(1, 1, 3)), M.shirt, [0, 0.47, fz(0.47) - 0.012], [Math.PI, 0, 0], [open, 0.3, 0.02]);
    if (d.top === 'vest') {
      // жилет виден только в вырезе пиджака: узкая полоса тёмного тона между лацканами
      const vest = mat(mix(d.topColor, '#1f2937', 0.5), null, 'cloth');
      sp.add(once('vestCone', () => new THREE.ConeGeometry(1, 1, 3)), vest, [0, 0.4, fz(0.4) - 0.006], [Math.PI, 0, 0], [0.085, 0.18, 0.02]);
      sp.add(G.cube, vest, [0, 0.27, fz(0.27) - 0.004], [], [0.1, 0.12, 0.012]);
      for (const by of [0.33, 0.27, 0.21]) sp.add(G.ballLo, M.gold, [0, by, fz(by) + 0.006], [], 0.011);
    }
    if (d.top === 'suit' || d.top === 'vest') {
      sp.add(G.cube, mat(tieColor), [0, 0.6, fz(0.6) + 0.004], [], [0.05, 0.04, 0.02]);
      sp.add(once('tie', () => new THREE.CylinderGeometry(0.5, 1, 1, 4)), mat(tieColor), [0, 0.45, fz(0.45) + 0.006], [0, Math.PI / 4, 0], [0.045, 0.26, 0.012]);
    }
    for (const sx of [-1, 1]) sp.add(G.cube, topDark, [sx * 0.085, 0.46, fz(0.46) + 0.004], [0.05, 0, sx * 0.38], [0.07, 0.3, 0.018]);
    const btn = d.top === 'coat' ? [0.3, 0.16] : [0.2];
    for (const by of btn) for (const sx of (d.top === 'coat' ? [-1, 1] : [0])) sp.add(G.ballLo, M.metal, [sx * 0.07, by, fz(by) + 0.008], [], 0.017);
    if (d.top !== 'coat') {
      sp.add(G.cube, mat('#f8fafc'), [0.15, 0.47, fz(0.47) + 0.002], [0, 0.2, 0], [0.06, 0.025, 0.012]); // платок
      for (const sx of [-1, 1]) sp.add(G.cube, topDark, [sx * 0.15, 0.12, fz(0.12)], [0, sx * 0.25, 0], [0.12, 0.012, 0.012]); // клапаны карманов
    } else {
      sp.add(once('coatCollar', () => G.ring(0.12, 0.04, Math.PI * 1.2)), top, [0, 0.62, -0.02], [-1.2, 0, -Math.PI * 0.1], [1.1, 1.1, 1]);
      sp.add(once('coatBelt', () => new THREE.CylinderGeometry(0.236, 0.236, 0.05, 22)), topDark, [0, 0.08, 0], [], [1.2, 1, 0.9]);
    }
  }

  // ----- голова и лицо -----
  const hd = S.head;
  hd.add(G.ballHi, skin, [0, 0, 0], [], [HEAD_R * HEAD_S[0], HEAD_R * HEAD_S[1], HEAD_R * HEAD_S[2]]);
  hd.add(G.ball, skin, [0, -0.2, 0.08], [], [0.25, 0.17, 0.24]); // щёчки и подбородок: мягкий низ лица
  for (const sx of [-1, 1]) {
    hd.add(G.ball, skin, [sx * 0.4, -0.04, -0.01], [], [0.05, 0.085, 0.07]);
    hd.add(G.ball, skinDark, [sx * 0.415, -0.04, 0.01], [], [0.02, 0.05, 0.035]);
    const cx = sx * 0.25, cy = -0.15;
    hd.add(G.ballLo, blush, [cx, cy, faceZ(cx, cy) - 0.012], [0, sx * 0.55, 0], [0.065, 0.04, 0.02]);
    const bx = sx * EYE_X, by = 0.14;
    hd.add(once('brow', () => G.capsule(0.017, 0.07)), hairM, [bx, by + (fem ? 0.01 : 0), faceZ(bx, by) + 0.003], [0, sx * 0.32, Math.PI / 2 + sx * (fem ? 0.22 : 0.12)], fem ? [0.7, 1, 0.8] : 1);
  }
  hd.add(G.ballLo, skinDark, [0, -0.11, faceZ(0, -0.11) + 0.004], [], [0.034, 0.026, 0.025]);
  // рот: маленькая открытая улыбка буквой «D» с язычком, по наклону лица (не тонкая линия)
  const my = -0.2, mz = faceZ(0, my) - 0.004;
  hd.add(once('mouthD', mouthGeo), fem ? M.mouthF : M.mouth, [0, my, mz], [0.5, 0, 0], 1);
  { const ty = -0.033, tz = 0.0095, c = Math.cos(0.5), sn = Math.sin(0.5); // точка на передней стороне рта, с тем же наклоном
    hd.add(once('tongue', tongueGeo), M.tongue, [0, my + ty * c - tz * sn, mz + ty * sn + tz * c], [0.5, 0, 0], 1); }

  // глаза (отдельная часть: моргают)
  const iris = mat(IRIS[d.hairColor] || '#4a2c17', { roughness: 0.2 }, 'gloss');
  // второй, светлый тон радужки снизу: глаза выглядят «живыми»
  const irisLo = mat(shade(IRIS[d.hairColor] || '#4a2c17', 1.6), { roughness: 0.2 }, 'gloss');
  for (const sx of [-1, 1]) S.eyes.add(G.ball, irisLo, [sx * EYE_X + sx * 0.004, -0.04, faceZ(sx * EYE_X, EYE_Y) + 0.012], [0, sx * 0.33, 0], [0.05, 0.035, 0.02]);
  for (const sx of [-1, 1]) {
    const ex = sx * EYE_X, zs = faceZ(ex, EYE_Y), ry = sx * 0.33;
    const at = (dx, dy, dz) => [ex + dx, dy, zs + dz];
    // крупные круглые глаза: белок, радужка с тёплым низом, зрачок, два блика — «живой» мультяшный взгляд
    S.eyes.add(G.ballHi, M.eye, at(0, 0, -0.022), [0, ry, 0], [0.104, 0.124, 0.05]);
    S.eyes.add(G.ballHi, iris, at(sx * 0.004, -0.01, 0.008), [0, ry, 0], [0.08, 0.094, 0.03]);
    S.eyes.add(G.ballHi, M.pupil, at(sx * 0.005, -0.012, 0.022), [0, ry, 0], [0.046, 0.056, 0.02]);
    S.eyes.add(G.ballLo, M.shine, at(0.03, 0.03, 0.035), [], [0.027, 0.029, 0.01]);
    S.eyes.add(G.ballLo, M.shine, at(-0.024, -0.04, 0.032), [], [0.013, 0.013, 0.007]);
    S.eyes.add(once('lash', () => G.ring(0.104, 0.011, Math.PI * 0.85)), M.pupil, at(0, 0.004, 0.012), [0, ry, Math.PI * 0.075], fem ? [1, 1.18, 1.5] : [1, 1.18, 1]);
    if (fem) for (const k of [0, 1]) S.eyes.add(once('lashWing', () => G.capsule(0.009, 0.035)), M.pupil, at(sx * (0.09 + k * 0.012), 0.07 - k * 0.03, 0.01), [0, ry, -sx * (0.9 + k * 0.4)], 1); // реснички в уголке
  }

  hairFor(hd, d.hair, hairM, hairHi, ['cap', 'hat', 'beanie', 'santa'].includes(d.headwear.id));
  accFor(S, d, hairM, skin);

  // ----- руки: плечо, предплечье, кисть -----
  for (const [up, low, sx] of [[S.upperL, S.lowerL, -1], [S.upperR, S.lowerR, 1]]) {
    up.add(once('upper', () => G.capsule(0.08, 0.1)), longSleeve || d.top === 'polo' || d.top === 'tee' ? top : skin, [0, -0.1, 0]);
    if (!longSleeve) {
      up.add(once('sleeveEdge', () => G.ring(0.083, 0.018)), topTrim, [0, -0.14, 0], [Math.PI / 2, 0, 0], 1);
      up.add(once('upperBare', () => G.capsule(0.07, 0.05)), skin, [0, -0.2, 0]);
    }
    low.add(once('lower', () => G.capsule(0.072, 0.08)), longSleeve ? top : skin, [0, -0.09, 0]);
    if (longSleeve) {
      const cuff = jacket ? M.shirt : (d.top === 'hoodie' ? topTrim : topDark);
      low.add(once('cuff', () => new THREE.CylinderGeometry(0.078, 0.078, 0.045, 16)), cuff, [0, -0.16, 0]);
    }
    low.add(G.ball, skin, [0, -0.225, 0.005], [], [0.078, 0.088, 0.07]);
    low.add(G.ballLo, skin, [sx * -0.055, -0.2, 0.035], [0, 0, sx * 0.5], [0.028, 0.04, 0.028]); // большой палец
  }

  // ----- ноги: бедро, голень, ботинок -----
  // ботинок — своя часть на шарнире щиколотки (ANKLE ниже колена): стопа перекатывается при шаге
  for (const [th, sh, ft] of [[S.thighL, S.shinL, S.footL], [S.thighR, S.shinR, S.footR]]) {
    th.add(once('thigh', () => G.capsule(0.097, 0.13)), bottom, [0, -0.13, 0]);
    sh.add(once('shin', () => G.capsule(0.09, 0.1)), bottom, [0, -0.1, 0]);
    sh.add(G.ball, bottom, [0, 0, 0], [], [0.094, 0.094, 0.094]); // колено: бедро и голень сходятся без «перетяжки»
    sh.add(once('turnup', () => new THREE.CylinderGeometry(0.095, 0.098, 0.05, 16)), bottomDark, [0, -0.19, 0]);
    ft.add(G.ball, shoes, [0, -0.255 + ANKLE, 0.045], [], [0.105, 0.08, 0.16]);
    ft.add(G.ball, shoes, [0, -0.25 + ANKLE, 0.13], [], [0.09, 0.07, 0.09]); // круглый мысок
    ft.add(once('soleR', () => new THREE.CylinderGeometry(1, 1, 1, 20)), M.sole, [0, -0.315 + ANKLE, 0.05], [], [0.11, 0.035, 0.17]);
    if (!jacket) for (const lz of [0.06, 0.11]) ft.add(G.cube, M.lace, [0, -0.178 + ANKLE, lz], [0.5, 0, 0], [0.09, 0.012, 0.015]);
  }

  const t = {};
  for (const [name, s] of Object.entries(S)) t[name] = merge(s.items);
  t.fem = fem;
  templates.set(key, t);
  return t;
}

function hairFor(hd, style, m, hi, underHat) {
  if (style === 'bald') return;
  const capR = style === 'buzz' ? 0.43 : 0.448;
  hd.add(once(`hairCap${capR}`, () => G.cap(capR, 0.56)), m, [0, 0.02, -0.02], [-0.7, 0, 0], [1, underHat ? 0.92 : 0.98, 0.98]);
  if (style === 'buzz') return;
  // затылок и виски
  hd.add(G.ball, m, [0, -0.06, -0.14], [], [0.41, 0.33, 0.3]);
  for (const sx of [-1, 1]) hd.add(G.ball, m, [sx * 0.37, 0.02, -0.04], [0, 0, sx * 0.15], [0.08, 0.2, 0.17]);
  if (underHat) return;
  const chunk = (x, y, z, rx, ry, rz, sx, sy, sz, mm = m) => hd.add(G.ball, mm, [x, y, z], [rx, ry, rz], [sx, sy, sz]);
  if (style === 'short') {
    // чёлка набок
    chunk(-0.12, 0.29, 0.24, -0.4, 0, 0.5, 0.17, 0.08, 0.11);
    chunk(0.06, 0.31, 0.25, -0.4, 0, 0.3, 0.17, 0.08, 0.11);
    chunk(0.2, 0.25, 0.22, -0.4, 0, -0.2, 0.12, 0.07, 0.1, hi);
  } else if (style === 'quiff') {
    // высокая укладка надо лбом
    chunk(0.02, 0.39, 0.13, -0.5, 0, 0.1, 0.27, 0.13, 0.24);
    chunk(0.08, 0.43, 0.2, -0.75, 0, -0.25, 0.17, 0.09, 0.15, hi);
    chunk(-0.15, 0.31, 0.22, -0.4, 0, 0.5, 0.14, 0.07, 0.1);
  } else if (style === 'side') {
    // пробор слева, волосы зачёсаны направо
    chunk(0.06, 0.33, 0.18, -0.45, 0, -0.32, 0.33, 0.12, 0.22);
    chunk(0.24, 0.24, 0.2, -0.4, 0, -0.7, 0.13, 0.08, 0.12, hi);
    hd.add(G.cube, mat(`#${m.color.clone().multiplyScalar(0.6).getHexString()}`), [-0.15, 0.38, 0.1], [-0.6, 0, 0.35], [0.012, 0.01, 0.2]); // линия пробора
  } else if (style === 'messy') {
    const spikes = [[-0.2, 0.3, 0.2, 0.6], [-0.05, 0.36, 0.22, 0.2], [0.12, 0.34, 0.22, -0.3], [0.25, 0.25, 0.18, -0.7], [0.0, 0.42, 0.02, 0], [-0.22, 0.38, -0.05, 0.6], [0.22, 0.37, -0.05, -0.6], [0, 0.38, -0.22, 0]];
    for (const [x, y, z, rz] of spikes) hd.add(G.cone, m, [x, y, z], [z > 0.1 ? 0.9 : (z < -0.1 ? -0.8 : 0), 0, rz], [0.09, 0.2, 0.09]);
    chunk(0, 0.33, 0.05, 0, 0, 0, 0.32, 0.12, 0.3, hi);
  } else if (style === 'bob' || style === 'long') {
    const long = style === 'long';
    hd.add(G.ball, m, [0, long ? -0.28 : -0.14, -0.12], [], [0.46, long ? 0.5 : 0.32, 0.32]);
    for (const sx of [-1, 1]) hd.add(G.ball, m, [sx * 0.37, long ? -0.2 : -0.1, 0.03], [0, 0, sx * 0.08], [0.1, long ? 0.42 : 0.26, 0.2]);
    chunk(0, 0.27, 0.27, -0.55, 0, 0, 0.34, 0.09, 0.12); // ровная чёлка
  } else if (style === 'bun') {
    hd.add(G.ball, m, [0, 0.42, -0.14], [], 0.15);
    hd.add(once('bunTie', () => G.ring(0.11, 0.02)), mat('#f472b6'), [0, 0.34, -0.12], [Math.PI / 2 - 0.4, 0, 0], 1);
    chunk(0.08, 0.28, 0.25, -0.45, 0, -0.35, 0.22, 0.08, 0.11);
  } else if (style === 'ponytail') {
    hd.add(G.ball, m, [0, 0.12, -0.42], [0.5, 0, 0], [0.12, 0.13, 0.12]);
    hd.add(once('tail', () => G.capsule(0.09, 0.32)), m, [0, -0.15, -0.5], [0.3, 0, 0], [1, 1, 0.85]);
    hd.add(once('tailTie', () => G.ring(0.08, 0.02)), mat('#2563eb'), [0, 0.05, -0.45], [0.5 + Math.PI / 2, 0, 0], 1);
    chunk(-0.08, 0.28, 0.25, -0.45, 0, 0.35, 0.22, 0.08, 0.11);
  } else if (style === 'curly') {
    for (let i = 0; i < 16; i++) {
      const a = (i / 16) * Math.PI * 2;
      hd.add(G.ballLo, i % 3 ? m : hi, [Math.cos(a) * 0.38, 0.12 + (i % 3) * 0.06, Math.sin(a) * 0.33 - 0.04], [], 0.12);
    }
    for (const [x, z] of [[0, 0.1], [-0.15, -0.1], [0.15, -0.1], [0, -0.25], [-0.18, 0.2], [0.18, 0.2]]) hd.add(G.ballLo, m, [x, 0.38, z], [], 0.13);
  }
}

/** Материал аксессуара: серебро и золото — металл, остальное — гладкий пластик или ткань */
function accMat(a, k = 1) {
  const color = k === 1 ? a.color : shade(a.color, k);
  return a.metal ? mat(color, { metalness: 0.75, roughness: 0.28 }) : mat(color, { roughness: 0.42 });
}

/** Аксессуары: каждый слот рисуется сам, их можно носить сразу несколько */
function accFor(S, d, hairM, skin) {
  const hd = S.head, sp = S.spine;
  const g = d.glasses;
  if (g.id !== 'none') {
    const frame = accMat(g);
    for (const sx of [-1, 1]) {
      // оправа больше глаза и стоит сразу перед ним (на 1 см впереди бликов): не висит в воздухе и не прячет глаз
      const ex = sx * EYE_X, ry = sx * 0.3, zs = faceZ(ex, EYE_Y) + 0.048;
      const R = g.id === 'round' ? 0.136 : g.id === 'shades' ? 0.148 : 0.128;
      if (g.id === 'glasses') hd.add(once('rim3', () => G.ring(0.128, 0.013)), frame, [ex, EYE_Y, zs], [0, ry, 0], [1, 0.96, 1]);
      else if (g.id === 'round') hd.add(once('rimRound3', () => G.ring(0.136, 0.011)), frame, [ex, EYE_Y, zs], [0, ry, 0], 1);
      else {
        hd.add(G.ball, M.lens, [ex, EYE_Y + 0.004, zs - 0.006], [0, ry, 0], [0.15, 0.128, 0.03]);
        hd.add(once('rimShade3', () => G.ring(0.148, 0.012, Math.PI)), frame, [ex, EYE_Y + 0.004, zs], [0, ry, 0], [1, 0.86, 1]);
      }
      // дужка: от края оправы до уха, вплотную к голове
      const fx = ex + sx * R * Math.cos(0.3), fz = zs - R * Math.sin(0.3), bx = sx * 0.418, bz = 0.02, by = EYE_Y + 0.03;
      const len = Math.hypot(fx - bx, fz - bz);
      hd.add(G.cube, frame, [(fx + bx) / 2, by, (fz + bz) / 2], [0, Math.atan2(fx - bx, fz - bz), 0], [0.013, 0.013, len]);
    }
    // перемычка над носом
    hd.add(G.cube, frame, [0, EYE_Y + (g.id === 'shades' ? 0.06 : 0.03), faceZ(0, EYE_Y) + 0.05], [], [g.id === 'shades' ? 0.08 : 0.06, 0.016, 0.016]);
  }
  const h = d.headwear;
  if (h.id === 'cap') {
    const m = accMat(h);
    // купол сидит на макушке, козырёк — над бровями, а не на глазах
    hd.add(once('capDome', () => G.cap(0.46, 0.5)), m, [0, 0.1, -0.01], [-0.12, 0, 0], [1, 0.8, 1]);
    hd.add(once('visor', () => new THREE.CylinderGeometry(0.3, 0.3, 0.025, 20, 1, false, -Math.PI / 2, Math.PI)), m, [0, 0.2, 0.25], [0.12, 0, 0], [1, 1, 1.05]);
    hd.add(G.ballLo, mat(lum(h.color) > 0.7 ? '#1f2937' : '#f8fafc'), [0, 0.47, -0.05], [], 0.035);
  } else if (h.id === 'hat') {
    const felt = h.metal ? accMat(h) : mat(h.color, { roughness: 0.7 });
    // шляпа надета на голову: поля на уровне верха лба, тулья охватывает макушку
    hd.add(G.cyl, felt, [0, 0.23, -0.02], [-0.12, 0, 0.05], [0.62, 0.03, 0.6]);
    hd.add(once('crown', () => new THREE.CylinderGeometry(0.33, 0.4, 0.32, 22)), felt, [0, 0.38, -0.03], [-0.12, 0, 0.05], 1);
    hd.add(once('hatBand2', () => new THREE.CylinderGeometry(0.392, 0.398, 0.06, 22, 1, true)), mat(shade(h.color, 0.45)), [0, 0.27, -0.025], [-0.12, 0, 0.05], 1);
  } else if (h.id === 'beanie') {
    const knit = mat(h.color, { roughness: 0.85 }, 'cloth');
    hd.add(once('beanie', () => G.cap(0.47, 0.52)), knit, [0, 0.05, -0.02], [-0.15, 0, 0], [1, 0.95, 1]);
    hd.add(once('beanieCuff', () => new THREE.CylinderGeometry(0.47, 0.47, 0.1, 24, 1, true)), mat(shade(h.color, 0.85), { roughness: 0.85, side: THREE.DoubleSide }, 'cloth'), [0, 0.1, -0.02], [-0.15, 0, 0], [1, 1, 1]);
    hd.add(G.ballLo, mat(mix(h.color, '#ffffff', 0.55), { roughness: 0.9 }), [0, 0.53, -0.1], [], 0.075); // помпон
  } else if (h.id === 'santa') {
    // шапка Деда Мороза (новогодний подарок): красный колпак, свисающий набок, белая опушка и помпон
    const red = mat('#c81e1e', { roughness: 0.8 }, 'cloth'), fur = mat('#f8fafc', { roughness: 1 }, 'cloth');
    hd.add(once('beanie', () => G.cap(0.47, 0.52)), red, [0, 0.05, -0.02], [-0.15, 0, 0], [1, 0.95, 1]);
    hd.add(once('santaTip', () => new THREE.ConeGeometry(0.3, 0.55, 16)), red, [0.12, 0.62, -0.12], [-0.35, 0, -0.75], 1);
    hd.add(once('santaCuff', () => new THREE.TorusGeometry(0.46, 0.075, 8, 28)), fur, [0, 0.1, -0.02], [Math.PI / 2 - 0.15, 0, 0], [1, 1, 1]);
    hd.add(G.ballLo, fur, [0.36, 0.72, -0.2], [], 0.09); // помпон на кончике
  } else if (h.id === 'headband') {
    // ободок: дуга через макушку от уха до уха, чуть ближе ко лбу; концы — над ушами
    hd.add(once('headbandArc', () => new THREE.TorusGeometry(0.468, 0.03, 8, 36, Math.PI * 0.86)), accMat(h), [0, -0.01, -0.02], [0.32, 0, Math.PI * 0.07], [1, 0.97, 1]);
  }
  const ph = d.headphones;
  if (ph.id === 'headphones') {
    const body = accMat(ph), pad = mat('#111827', { roughness: 0.7 });
    // поверх шапки или кепки дужка шире; под шляпой дужку не видно — только чашки
    const hw = d.headwear.id, over = hw === 'beanie' || hw === 'santa' || hw === 'cap', under = hw === 'hat';
    const cx = over ? 0.47 : 0.44;
    if (!under) hd.add(once(over ? 'bandOver' : 'band', () => G.ring(over ? 0.53 : 0.47, 0.03, Math.PI)), body, [0, over ? 0.02 : 0.0, -0.02], [0, 0, 0], over ? [0.92, 1, 1] : 1);
    for (const sx of [-1, 1]) {
      hd.add(G.cyl, body, [sx * cx, -0.04, 0], [0, 0, Math.PI / 2], [0.11, 0.08, 0.11]);
      hd.add(G.cyl, pad, [sx * (cx + 0.045), -0.04, 0], [0, 0, Math.PI / 2], [0.08, 0.02, 0.08]);
    }
  }
  // борода и усы убраны из редактора: старые сохранения с ними показываются без них
  const n = d.neck;
  if (n.id === 'scarf') {
    const wool = mat(n.color, { roughness: 0.85 }, 'cloth');
    sp.add(once('scarf', () => G.ring(0.12, 0.05)), wool, [0, 0.6, 0.01], [Math.PI / 2 - 0.2, 0, 0], [1.05, 1, 1]);
    const woolDark = mat(shade(n.color, 0.8), { roughness: 0.85 }, 'cloth');
    // узел сбоку и два мягких конца разной длины (не плоская табличка) с бахромой
    sp.add(G.ball, wool, [0.07, 0.555, chestZ(0.555) + 0.035], [], [0.06, 0.05, 0.045]);
    for (const [x, y, len, rz] of [[0.1, 0.42, 0.2, -0.08], [0.025, 0.45, 0.14, 0.22]]) {
      const z = chestZ(y) + 0.045 + (x < 0.06 ? 0.012 : 0);
      sp.add(once('scarfTail' + len, () => G.capsule(0.05, len - 0.1)), wool, [x, y, z], [0.06, 0, rz], [1, 1, 0.42]);
      const ey = y - len / 2, ex = x + Math.sin(-rz) * (len / 2);
      for (const k of [-1, 0, 1]) sp.add(G.cyl, woolDark, [ex + k * 0.026, ey + 0.004, z - 0.004 * k * k], [0, 0, rz], [0.008, 0.04, 0.008]);
    }
  } else if (n.id === 'badge') {
    sp.add(once('lanyard', () => G.ring(0.13, 0.009, Math.PI)), accMat(n), [0, 0.5, 0.04], [Math.PI / 2 + 0.45, 0, Math.PI], [1, 1.5, 1]);
    sp.add(G.cube, mat('#f8fafc', { roughness: 0.3 }), [0, 0.33, chestZ(0.33) + 0.03], [0.08, 0, 0], [0.11, 0.14, 0.01]);
    sp.add(G.cube, accMat(n), [0, 0.375, chestZ(0.375) + 0.036], [0.08, 0, 0], [0.11, 0.035, 0.005]);
    sp.add(G.cube, mat('#94a3b8'), [0, 0.32, chestZ(0.32) + 0.036], [0.08, 0, 0], [0.07, 0.012, 0.004]);
  } else if (n.id === 'chain') {
    sp.add(once('chain', () => G.ring(0.115, 0.009)), accMat(n.metal ? n : { color: '#d4a23a', metal: true }), [0, 0.57, 0.06], [Math.PI / 2 - 0.55, 0, 0], [1.05, 1.2, 1]);
    sp.add(G.ballLo, accMat(n), [0, 0.47, chestZ(0.47) + 0.02], [], 0.025);
  }
  const b = d.bag;
  if (b.id === 'bag') {
    const m = b.metal ? accMat(b) : mat(b.color, { roughness: 0.45 });
    S.lowerR.add(G.cube, m, [0, -0.45, 0.02], [], [0.08, 0.26, 0.36]);
    S.lowerR.add(G.cube, M.gold, [0.045, -0.39, 0.02], [], [0.01, 0.04, 0.06]);
    S.lowerR.add(once('handle', () => G.ring(0.05, 0.012, Math.PI)), m, [0, -0.32, 0.02], [0, Math.PI / 2, 0], 1);
  } else if (b.id === 'backpack') {
    const m = mat(b.color, { roughness: 0.7 }, 'cloth'), dark = mat(shade(b.color, 0.7), { roughness: 0.7 }, 'cloth');
    sp.add(G.cube, m, [0, 0.32, -0.26], [], [0.36, 0.42, 0.16]);
    sp.add(G.ball, m, [0, 0.53, -0.26], [], [0.18, 0.05, 0.08]);
    sp.add(G.cube, dark, [0, 0.22, -0.345], [], [0.26, 0.16, 0.03]); // передний карман
    for (const sx of [-1, 1]) {
      sp.add(G.cube, dark, [sx * 0.14, 0.55, 0.0], [0, 0, 0], [0.04, 0.03, 0.42]);
      sp.add(G.cube, dark, [sx * 0.15, 0.36, chestZ(0.36) + 0.012], [0, 0, sx * 0.05], [0.04, 0.34, 0.015]);
    }
  }
  const w = d.watch;
  if (w.id === 'watch') {
    S.lowerL.add(G.cyl, accMat(w), [0, -0.15, 0], [], [0.08, 0.04, 0.08]);
    S.lowerL.add(G.cyl, mat('#0f172a', { roughness: 0.15 }, 'gloss'), [-0.08, -0.15, 0], [0, 0, Math.PI / 2], [0.03, 0.01, 0.03]);
  } else if (w.id === 'bracelet') {
    S.lowerL.add(once('bracelet', () => G.ring(0.078, 0.013)), accMat(w), [0, -0.165, 0], [Math.PI / 2, 0, 0], 1);
  }
  const e = d.earrings;
  if (e.id !== 'none') {
    const m = accMat(e);
    for (const sx of [-1, 1]) {
      if (e.id === 'studs') hd.add(G.ballLo, m, [sx * 0.43, -0.1, 0.0], [], 0.026);
      else hd.add(once('hoop', () => G.ring(0.045, 0.009)), m, [sx * 0.435, -0.15, 0.0], [0, Math.PI / 2, 0], 1);
    }
  }
}

// ---------- сборка фигуры из шаблона ----------
function pivot(parent, x, y, z) { const g = new THREE.Group(); g.position.set(x, y, z); parent.add(g); return g; }
function fill(group, parts, cast = true) {
  for (const { geo, material } of parts) {
    const m = new THREE.Mesh(geo, material);
    m.castShadow = cast && material !== M.shine;
    group.add(m);
  }
}

function buildRig(look) {
  const T = template(look);
  const rig = new THREE.Group();
  const pelvis = pivot(rig, 0, PELVIS_Y, 0); fill(pelvis, T.pelvis);
  const spine = pivot(pelvis, 0, 0.04, 0); fill(spine, T.spine);
  const head = pivot(spine, 0, 0.98, 0); fill(head, T.head);
  // глаза собраны вокруг своей высоты: моргание сжимает их к центру
  const eyes = pivot(head, 0, EYE_Y, 0); fill(eyes, T.eyes, false);
  const arms = [[-1, T.upperL, T.lowerL], [1, T.upperR, T.lowerR]].map(([sx, up, low]) => {
    const sh = pivot(spine, sx * (T.fem ? 0.3 : 0.33), 0.5, 0); fill(sh, up);
    const el = pivot(sh, 0, -0.22, 0); fill(el, low);
    sh.rotation.z = sx * 0.14;
    return { sh, el, sx };
  });
  const legs = [[-1, T.thighL, T.shinL, T.footL], [1, T.thighR, T.shinR, T.footR]].map(([sx, th, shn, ft]) => {
    const hip = pivot(rig, sx * 0.12, PELVIS_Y, 0); fill(hip, th);
    const knee = pivot(hip, 0, -0.28, 0); fill(knee, shn);
    const foot = pivot(knee, 0, -ANKLE, 0); fill(foot, ft);
    return { hip, knee, foot };
  });
  const blob = new THREE.Mesh(G.shadow, M.shadow); blob.rotation.x = -Math.PI / 2; blob.position.y = 0.02; blob.renderOrder = -1; rig.add(blob);
  return { rig, pelvis, spine, head, eyes, arms, legs, blob };
}

// ---------- публичные функции ----------
/** Человек: id задаёт внешность по умолчанию, look — выбранную (24 числа, см. city-look.js) */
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
}

export function setPersonName(g, name) {
  if (g.userData.label) { g.remove(g.userData.label); g.userData.label.material.map.dispose(); }
  const l = labelSprite(name, { size: 40, scale: 0.38 }); // крупный холст: имя чёткое и издалека
  l.position.y = 2.6;
  g.add(l);
  g.userData.label = l;
}

/** Статус над именем («⛔ Не беспокоить», «📞 На созвоне»); пустой текст — убрать. dnd — красная плашка */
export function setPersonBadge(g, text, dnd = false) {
  const key = `${text}|${dnd}`;
  if (g.userData.badgeKey === key) return;
  g.userData.badgeKey = key;
  if (g.userData.badge) { g.remove(g.userData.badge); g.userData.badge.material.map.dispose(); g.userData.badge = null; }
  if (!text) return;
  const t = text.length > 28 ? `${text.slice(0, 27)}…` : text;
  const b = labelSprite(t, dnd ? { size: 34, scale: 0.2, color: '#ffffff', bg: 'rgba(220,38,38,0.92)' } : { size: 34, scale: 0.2, color: '#78350f', bg: 'rgba(254,243,199,0.95)' });
  b.position.y = 2.9;
  g.add(b);
  g.userData.badge = b;
}

/**
 * Анимация: state — 'idle' (стоит), 'walk' (идёт), 'sit' (сидит за столом), 'rest' (сидит в кресле), 'bike' (едет на велосипеде).
 * Вызывать каждый кадр; t — секунды. opts.speed — скорость в м/с: шаг подстраивается под неё,
 * ноги не скользят, на бегу шаг шире, корпус наклоняется вперёд.
 * Позы не переключаются рывком: каждый сустав плавно догоняет свою цель.
 */
const POSE_KEYS = ['hipL', 'hipR', 'hipZL', 'hipZR', 'kneeL', 'kneeR', 'footL', 'footR', 'shL', 'shR', 'shZL', 'shZR', 'elL', 'elR',
  'pelvisY', 'pelvisX', 'pelvisRY', 'pelvisRZ', 'lean', 'spineY', 'spineZ', 'headX', 'headY', 'headZ', 'breath'];
const LEG = 0.6; // длина ноги от бедра до пятки
const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));

function targetPose(ud, t, state, speed) {
  const phase = ud.phase || 0;
  const q = {};
  for (const k of POSE_KEYS) q[k] = 0;
  q.pelvisY = PELVIS_Y; q.shZL = -0.14; q.shZR = 0.14; q.elL = -0.15; q.elR = -0.15;
  if (state === 'walk') {
    const v = Math.max(0.6, speed || 2.2);
    const run = Math.min(1, Math.max(0, (v - 2.6) / 2)); // 0 — шаг, 1 — лёгкий бег
    const A = Math.min(0.78, 0.36 + v * 0.085); // размах бедра
    const ph = ud.gait;
    const s = Math.sin(ph), c = Math.cos(ph);
    // бёдра: вперёд-назад; колено сгибается в переносе ноги и чуть-чуть при опоре
    q.hipL = s * A; q.hipR = -s * A;
    q.kneeL = Math.max(0, -c) * (0.7 + run * 0.6) + Math.max(0, c) * 0.08;
    q.kneeR = Math.max(0, c) * (0.7 + run * 0.6) + Math.max(0, -c) * 0.08;
    // стопа: пятка — в начале шага носок вверх, в толчке — носок вниз
    q.footL = -(q.hipL + q.kneeL) + (s > 0 ? s * 0.45 : s * 0.2);
    q.footR = -(q.hipR + q.kneeR) + (-s > 0 ? -s * 0.45 : -s * 0.2);
    // руки — навстречу ногам; локоть догоняет плечо с запаздыванием
    const arm = 0.42 + A * 0.35 + run * 0.15;
    q.shL = -s * arm; q.shR = s * arm;
    q.elL = -0.25 - run * 0.75 - Math.max(0, Math.sin(ph - 0.5)) * 0.3;
    q.elR = -0.25 - run * 0.75 - Math.max(0, -Math.sin(ph - 0.5)) * 0.3;
    q.shZL = -0.12 - run * 0.05; q.shZR = 0.12 + run * 0.05;
    // таз: подпрыгивает дважды за шаг, поворачивается за ногой и проседает над опорой
    const bob = Math.abs(c);
    q.pelvisY = PELVIS_Y - 0.015 + bob * (0.035 + run * 0.05);
    q.pelvisRY = s * 0.12; q.pelvisRZ = -c * 0.035 * (s > 0 ? 1 : -1) * 0.6;
    q.pelvisX = s * 0.012;
    // корпус: встречный поворот плеч, наклон вперёд на бегу; голова держит взгляд ровно
    q.spineY = -s * (0.2 + run * 0.08);
    q.lean = 0.04 + run * 0.16;
    q.headX = -q.lean * 0.7 - (bob - 0.5) * 0.03;
    q.headY = s * 0.08;
    q.headZ = s * 0.025;
  } else if (state === 'sit' || state === 'bike' || state === 'rest') {
    const bike = state === 'bike';
    const rest = state === 'rest'; // сидит в кресле или на диване: руки на коленях, не печатает
    const pedal = bike ? Math.sin(t * 9 + phase) * 0.45 : 0;
    q.hipL = -1.4 + pedal; q.hipR = -1.4 - pedal;
    q.kneeL = 1.4 - pedal * 0.8; q.kneeR = 1.4 + pedal * 0.8;
    q.footL = -(q.hipL + q.kneeL) + (bike ? pedal * 0.3 : 0.05);
    q.footR = -(q.hipR + q.kneeR) - (bike ? pedal * 0.3 : -0.05);
    // руки на клавиатуре (лёгкая работа пальцами) или на руле
    const type = bike ? 0 : 1;
    q.shL = -0.9 + type * Math.sin(t * 9) * 0.04; q.shR = -0.9 + type * Math.cos(t * 11) * 0.04;
    q.elL = -0.7; q.elR = -0.7;
    q.shZL = -0.18; q.shZR = 0.18;
    // отдыхает: руки опущены, ладони лежат на бёдрах (раньше разворот плеч перетирал позу и руки висели в воздухе)
    if (rest) { q.shL = -0.32 + Math.sin(t * 0.7 + phase) * 0.02; q.shR = -0.32; q.elL = -0.6; q.elR = -0.6; q.shZL = -0.07; q.shZR = 0.07; }
    q.pelvisY = bike ? 1.0 : 0.68; q.lean = bike ? 0.22 : 0.06;
    q.headX = bike ? -0.12 : Math.sin(t * 1.3 + phase) * 0.04;
    q.headY = bike ? 0 : Math.sin(t * 0.37 + phase) * 0.18 * Math.max(0, Math.sin(t * 0.13 + phase * 2));
    q.breath = Math.sin(t * 2 + phase);
  } else {
    // стоит: дышит, переносит вес с ноги на ногу, оглядывается
    const br = Math.sin(t * 2.1 + phase);
    const ws = Math.sin(t * 0.42 + phase * 1.7); // перенос веса
    q.breath = br;
    q.pelvisX = ws * 0.03;
    q.pelvisRZ = -ws * 0.045;
    q.pelvisY = PELVIS_Y - Math.abs(ws) * 0.008 + br * 0.004;
    q.hipZL = ws * 0.045; q.hipZR = ws * 0.045;
    // ненагруженная нога расслаблена: колено чуть согнуто
    q.kneeL = Math.max(0, -ws) * 0.16; q.kneeR = Math.max(0, ws) * 0.16;
    q.hipL = -q.kneeL * 0.45; q.hipR = -q.kneeR * 0.45;
    q.footL = -(q.hipL + q.kneeL); q.footR = -(q.hipR + q.kneeR);
    q.spineZ = ws * 0.03;
    q.shL = br * 0.025 + ws * 0.03; q.shR = br * 0.025 - ws * 0.03;
    q.shZL = -0.13 - br * 0.02; q.shZR = 0.13 + br * 0.02;
    q.elL = -0.18 - Math.max(0, ws) * 0.08; q.elR = -0.18 - Math.max(0, -ws) * 0.08;
    // взгляд: иногда в сторону, с наклоном головы
    const look = Math.sin(t * 0.5 + phase * 2) * Math.max(0, Math.sin(t * 0.21 + phase));
    q.headY = look * 0.35;
    q.headZ = Math.sin(t * 0.7 + phase) * 0.05 - ws * 0.03;
    q.headX = Math.sin(t * 0.33 + phase) * 0.04;
  }
  return q;
}

export function animatePerson(g, t, state = 'idle', opts = {}) {
  const P = g.userData.parts;
  if (!P) return;
  const ud = g.userData;
  const dt = ud.lastT === undefined ? 0 : Math.min(0.1, Math.max(0, t - ud.lastT));
  ud.lastT = t;
  if (ud.gait === undefined) ud.gait = ud.phase || 0;
  // шаг по пройденному пути: за цикл (два шага) — четыре проекции ноги
  if (state === 'walk') {
    const v = Math.max(0.6, opts.speed || 2.2);
    const A = Math.min(0.78, 0.36 + v * 0.085);
    ud.gait += dt * (v / (4 * LEG * Math.sin(A))) * Math.PI * 2;
  }
  const q = targetPose(ud, t, state, opts.speed);
  // поворот корпуса в повороте: лёгкий крен внутрь
  const yaw = g.rotation.y;
  const turn = dt > 0 && ud.lastYaw !== undefined ? wrap(yaw - ud.lastYaw) / dt : 0;
  ud.lastYaw = yaw;
  q.spineZ += Math.max(-0.14, Math.min(0.14, -turn * (state === 'walk' ? 0.035 : 0.01)));
  // плавность: смена позы — за ~0,15 с, цикл шага — почти без задержки
  const cur = ud.pose || (ud.pose = { ...q });
  const fast = 1 - Math.exp(-dt * (state === 'walk' ? 45 : 9));
  const slow = 1 - Math.exp(-dt * 7);
  if (ud.poseState !== state) { ud.poseState = state; ud.blendUntil = t + 0.35; }
  const k = t < (ud.blendUntil || 0) ? slow : fast;
  for (const key of POSE_KEYS) cur[key] += (q[key] - cur[key]) * (dt === 0 ? 1 : (key === 'spineZ' ? slow : k));

  const [L, R] = P.legs, [AL, AR] = P.arms;
  L.hip.rotation.x = cur.hipL; R.hip.rotation.x = cur.hipR;
  L.hip.rotation.z = cur.hipZL; R.hip.rotation.z = cur.hipZR;
  L.knee.rotation.x = cur.kneeL; R.knee.rotation.x = cur.kneeR;
  L.foot.rotation.x = cur.footL; R.foot.rotation.x = cur.footR;
  AL.sh.rotation.x = cur.shL; AR.sh.rotation.x = cur.shR;
  AL.sh.rotation.z = cur.shZL; AR.sh.rotation.z = cur.shZR;
  AL.el.rotation.x = cur.elL; AR.el.rotation.x = cur.elR;
  P.pelvis.position.set(cur.pelvisX, cur.pelvisY, 0);
  P.pelvis.rotation.set(0, cur.pelvisRY, cur.pelvisRZ);
  L.hip.position.set(-0.12 + cur.pelvisX, cur.pelvisY, 0);
  R.hip.position.set(0.12 + cur.pelvisX, cur.pelvisY, 0);
  P.spine.rotation.set(cur.lean, cur.spineY, cur.spineZ);
  const b = cur.breath * 0.012;
  P.spine.scale.set(1 + b, 1 + b * 0.4, 1 + b);
  P.head.rotation.set(cur.headX, cur.headY, cur.headZ);
  // моргание: веки плавно смыкаются и открываются; иногда — двойное
  const bt = (t + (ud.phase || 0) * 3) % 4.3;
  const blink = (x) => (x >= 0 && x < 0.16 ? Math.sin((x / 0.16) * Math.PI) : 0);
  const close = Math.max(blink(bt), (ud.phase || 0) > 3 ? blink(bt - 0.28) : 0);
  P.eyes.scale.y = 1 - close * 0.88;
  // пятно под ногами — только без настоящих теней: с тенями оно мерцало поверх силуэта
  P.blob.visible = state !== 'bike' && BLOB;
  // тень сжимается, когда ноги в воздухе, и вытягивается по шагу
  const air = Math.max(0, cur.pelvisY - PELVIS_Y) * 4;
  P.blob.scale.set(1 - air * 0.3, 1 + Math.abs(cur.hipL) * 0.25 - air * 0.3, 1);
}

/** Совместимость: шаг походки */
export const animateWalk = (g, t, moving) => animatePerson(g, t, moving ? 'walk' : 'idle');

/** Спрятать фигуру (например, когда герой в машине) */
export function setPersonVisible(g, on) {
  if (g.userData.parts) g.userData.parts.rig.visible = on;
}
