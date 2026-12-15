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

// ---------- общие заготовки (единичные формы, размер задаёт масштаб) ----------
const G = {
  ball: new THREE.SphereGeometry(1, 18, 14),
  ballLo: new THREE.SphereGeometry(1, 10, 8),
  cap: (r, end) => new THREE.SphereGeometry(r, 24, 14, 0, Math.PI * 2, 0, Math.PI * end),
  capsule: (r, len) => new THREE.CapsuleGeometry(r, len, 5, 14),
  cyl: new THREE.CylinderGeometry(1, 1, 1, 18),
  cone: new THREE.ConeGeometry(1, 1, 16),
  cube: new THREE.BoxGeometry(1, 1, 1),
  ring: (r, tube, arc = Math.PI * 2) => new THREE.TorusGeometry(r, tube, 6, 22, arc),
  shadow: new THREE.CircleGeometry(0.42, 20),
};
const geoCache = new Map();
const once = (key, make) => { if (!geoCache.has(key)) geoCache.set(key, make()); return geoCache.get(key); };

const mats = new Map();
function mat(color, extra) {
  const key = `${color}|${extra ? JSON.stringify(extra) : ''}`;
  if (!mats.has(key)) mats.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.62, metalness: 0.02, ...(extra || {}) }));
  return mats.get(key);
}
const M = {
  eye: mat('#ffffff', { roughness: 0.25 }), pupil: mat('#0b0b0f', { roughness: 0.15 }), shine: new THREE.MeshBasicMaterial({ color: 0xffffff }),
  mouth: mat('#7f2d2d', { roughness: 0.5 }), sole: mat('#f5f5f4'), metal: mat('#1f2937', { metalness: 0.55, roughness: 0.3 }), shirt: mat('#f8fafc'),
  lens: mat('#0b1220', { metalness: 0.6, roughness: 0.08 }), lace: mat('#fafafa'), gold: mat('#d4a017', { metalness: 0.7, roughness: 0.3 }),
  leather: mat('#7c4a24', { roughness: 0.45 }),
  shadow: new THREE.MeshBasicMaterial({ color: 0x000000, transparent: true, opacity: 0.2, depthWrite: false }),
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
    upperL: seg(), upperR: seg(), lowerL: seg(), lowerR: seg(), thighL: seg(), thighR: seg(), shinL: seg(), shinR: seg(),
  };
  const skin = mat(d.skin, { roughness: 0.55 });
  const skinDark = mat(shade(d.skin, 0.9), { roughness: 0.55 });
  const blush = mat(mix(d.skin, '#ff7a8a', 0.45), { roughness: 0.8 });
  const hairM = mat(d.hairColor, { roughness: 0.5 });
  const hairHi = mat(shade(d.hairColor, 1.25), { roughness: 0.45 });
  const top = mat(d.topColor), topDark = mat(shade(d.topColor, 0.72)), topTrim = mat(shade(d.topColor, 0.85));
  const bottom = mat(d.bottomColor), bottomDark = mat(shade(d.bottomColor, 0.8));
  const shoes = mat(d.shoesColor, { roughness: 0.4 });
  const tieColor = lum(d.topColor) > 0.55 ? '#1e3a8a' : (d.topColor === '#dc2626' ? '#111827' : '#b91c1c');
  const longSleeve = d.top !== 'tee' && d.top !== 'polo';
  const jacket = ['blazer', 'suit', 'vest', 'coat'].includes(d.top);

  // ----- таз и брюки -----
  S.pelvis.add(once('hips', () => G.capsule(0.2, 0.08)), d.top === 'coat' ? top : bottom, [0, 0.02, 0], [], [1.25, 1, 0.95]);
  if (d.top !== 'hoodie' && d.top !== 'coat') {
    S.pelvis.add(once('belt', () => G.ring(0.21, 0.03)), mat(shade(d.bottomColor, 0.4), { roughness: 0.4 }), [0, 0.16, 0], [Math.PI / 2, 0, 0], [1.2, 0.92, 1]);
    S.pelvis.add(G.cube, M.gold, [0, 0.16, 0.235], [], [0.06, 0.045, 0.02]);
  }
  if (d.top === 'coat') {
    // полы пальто до середины бедра
    S.pelvis.add(once('coatSkirt', () => new THREE.CylinderGeometry(0.27, 0.32, 0.4, 20, 1, true)), mat(d.topColor, { side: THREE.DoubleSide }), [0, -0.12, 0], [], [1.12, 1, 0.92]);
    for (const by of [0.06, -0.12]) for (const sx of [-1, 1]) S.pelvis.add(G.ballLo, M.metal, [sx * 0.07, by, 0.29], [], 0.02);
  }

  // ----- корпус и одежда -----
  const sp = S.spine;
  sp.add(once('chest', () => G.capsule(0.23, 0.2)), top, [0, 0.3, 0], [], [1.18, 1, 0.86]);
  for (const sx of [-1, 1]) sp.add(G.ball, top, [sx * 0.28, 0.5, 0], [], [0.095, 0.085, 0.095]); // круглые плечи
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
    sp.add(once('hem', () => new THREE.CylinderGeometry(0.235, 0.235, 0.07, 22)), topTrim, [0, 0.02, 0], [], [1.2, 1, 0.9]);
  } else if (jacket) {
    // рубашка в вырезе, лацканы, пуговицы, платок в кармане
    const open = d.top === 'vest' ? 0.13 : 0.1;
    sp.add(once('vee', () => new THREE.ConeGeometry(1, 1, 3)), M.shirt, [0, 0.47, fz(0.47) - 0.012], [Math.PI, 0, 0], [open, 0.3, 0.02]);
    if (d.top === 'vest') {
      const vest = mat(mix(d.topColor, '#a16207', 0.35));
      sp.add(once('vestCone', () => new THREE.ConeGeometry(1, 1, 3)), vest, [0, 0.4, fz(0.4) - 0.006], [Math.PI, 0, 0], [0.09, 0.18, 0.02]);
      sp.add(G.cube, vest, [0, 0.22, fz(0.22) - 0.004], [], [0.24, 0.2, 0.012]);
      for (const by of [0.33, 0.25, 0.17]) sp.add(G.ballLo, M.gold, [0, by, fz(by) + 0.006], [], 0.012);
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
  hd.add(G.ball, skin, [0, 0, 0], [], [HEAD_R * HEAD_S[0], HEAD_R * HEAD_S[1], HEAD_R * HEAD_S[2]]);
  hd.add(G.ball, skin, [0, -0.2, 0.08], [], [0.25, 0.17, 0.24]); // щёчки и подбородок: мягкий низ лица
  for (const sx of [-1, 1]) {
    hd.add(G.ball, skin, [sx * 0.4, -0.04, -0.01], [], [0.05, 0.085, 0.07]);
    hd.add(G.ball, skinDark, [sx * 0.415, -0.04, 0.01], [], [0.02, 0.05, 0.035]);
    const cx = sx * 0.25, cy = -0.15;
    hd.add(G.ballLo, blush, [cx, cy, faceZ(cx, cy) - 0.012], [0, sx * 0.55, 0], [0.065, 0.04, 0.02]);
    const bx = sx * EYE_X, by = 0.14;
    hd.add(once('brow', () => G.capsule(0.017, 0.07)), hairM, [bx, by, faceZ(bx, by) + 0.003], [0, sx * 0.32, Math.PI / 2 + sx * 0.12], 1);
  }
  hd.add(G.ballLo, skinDark, [0, -0.11, faceZ(0, -0.11) + 0.004], [], [0.034, 0.026, 0.025]);
  hd.add(once('smile', () => G.ring(0.055, 0.013, Math.PI)), M.mouth, [0, -0.205, faceZ(0, -0.205) - 0.003], [0.15, 0, Math.PI], 1);

  // глаза (отдельная часть: моргают)
  const iris = mat(IRIS[d.hairColor] || '#4a2c17', { roughness: 0.2 });
  for (const sx of [-1, 1]) {
    const ex = sx * EYE_X, zs = faceZ(ex, EYE_Y), ry = sx * 0.33;
    const at = (dx, dy, dz) => [ex + dx, dy, zs + dz];
    S.eyes.add(G.ball, M.eye, at(0, 0, -0.022), [0, ry, 0], [0.1, 0.12, 0.05]);
    S.eyes.add(G.ball, iris, at(sx * 0.004, -0.008, 0.008), [0, ry, 0], [0.074, 0.088, 0.03]);
    S.eyes.add(G.ball, M.pupil, at(sx * 0.005, -0.01, 0.022), [0, ry, 0], [0.042, 0.052, 0.02]);
    S.eyes.add(G.ballLo, M.shine, at(sx * 0.0 + 0.028, 0.032, 0.04), [], [0.022, 0.024, 0.012]);
    S.eyes.add(G.ballLo, M.shine, at(-0.022, -0.035, 0.036), [], [0.011, 0.011, 0.008]);
    S.eyes.add(once('lash', () => G.ring(0.1, 0.012, Math.PI * 0.85)), M.pupil, at(0, 0.004, 0.012), [0, ry, Math.PI * 0.075], [1, 1.18, 1]);
  }

  hairFor(hd, d.hair, hairM, hairHi, d.extra === 'cap' || d.extra === 'hat');
  extraFor(S, d.extra, hairM, top);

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
  for (const [th, sh] of [[S.thighL, S.shinL], [S.thighR, S.shinR]]) {
    th.add(once('thigh', () => G.capsule(0.1, 0.12)), bottom, [0, -0.13, 0]);
    sh.add(once('shin', () => G.capsule(0.088, 0.1)), bottom, [0, -0.1, 0]);
    sh.add(once('turnup', () => new THREE.CylinderGeometry(0.095, 0.098, 0.05, 16)), bottomDark, [0, -0.19, 0]);
    sh.add(G.ball, shoes, [0, -0.255, 0.045], [], [0.105, 0.08, 0.16]);
    sh.add(G.cube, M.sole, [0, -0.315, 0.045], [], [0.2, 0.035, 0.32]);
    if (!jacket) for (const lz of [0.06, 0.11]) sh.add(G.cube, M.lace, [0, -0.178, lz], [0.5, 0, 0], [0.09, 0.012, 0.015]);
  }

  const t = {};
  for (const [name, s] of Object.entries(S)) t[name] = merge(s.items);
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

function extraFor(S, extra, hairM, top) {
  const hd = S.head;
  if (extra === 'glasses' || extra === 'shades') {
    for (const sx of [-1, 1]) {
      const ex = sx * EYE_X, zs = faceZ(ex, EYE_Y) + 0.03;
      if (extra === 'glasses') hd.add(once('rim', () => G.ring(0.105, 0.014)), M.metal, [ex, EYE_Y, zs], [0, sx * 0.3, 0], [1, 1.05, 1]);
      else { hd.add(G.ball, M.lens, [ex, EYE_Y + 0.01, zs - 0.005], [0, sx * 0.3, 0], [0.12, 0.095, 0.03]); }
      hd.add(G.cube, M.metal, [sx * 0.32, EYE_Y + 0.02, zs - 0.18], [0, sx * 0.45, 0], [0.012, 0.012, 0.28]);
    }
    hd.add(G.cube, M.metal, [0, EYE_Y + (extra === 'shades' ? 0.08 : 0.02), faceZ(0, 0) + 0.03], [], [extra === 'shades' ? 0.5 : 0.07, 0.016, 0.016]);
  } else if (extra === 'headphones') {
    hd.add(once('band', () => G.ring(0.47, 0.03, Math.PI)), M.metal, [0, 0.0, -0.02], [0, 0, 0], 1);
    for (const sx of [-1, 1]) {
      hd.add(G.cyl, M.metal, [sx * 0.44, -0.04, 0], [0, 0, Math.PI / 2], [0.11, 0.08, 0.11]);
      hd.add(G.cyl, top, [sx * 0.485, -0.04, 0], [0, 0, Math.PI / 2], [0.08, 0.02, 0.08]);
    }
  } else if (extra === 'cap') {
    hd.add(once('capDome', () => G.cap(0.46, 0.5)), top, [0, 0.06, 0], [-0.12, 0, 0], [1, 0.82, 1]);
    hd.add(once('visor', () => new THREE.CylinderGeometry(0.3, 0.3, 0.025, 20, 1, false, -Math.PI / 2, Math.PI)), top, [0, 0.1, 0.24], [0.15, 0, 0], [1, 1, 1.05]);
    hd.add(G.ballLo, mat('#f8fafc'), [0, 0.44, -0.04], [], 0.035);
  } else if (extra === 'hat') {
    const felt = mat('#1f2937', { roughness: 0.7 });
    hd.add(G.cyl, felt, [0, 0.27, -0.02], [-0.12, 0, 0.05], [0.62, 0.03, 0.6]);
    hd.add(once('crown', () => new THREE.CylinderGeometry(0.33, 0.37, 0.3, 22)), felt, [0, 0.41, -0.03], [-0.12, 0, 0.05], 1);
    hd.add(once('hatBand', () => new THREE.CylinderGeometry(0.372, 0.372, 0.06, 22, 1, true)), mat('#111827'), [0, 0.3, -0.02], [-0.12, 0, 0.05], 1);
  } else if (extra === 'beard') {
    // аккуратная бородка по линии челюсти, рот остаётся виден
    hd.add(once('beard', () => new THREE.SphereGeometry(0.43, 22, 10, Math.PI * 0.15, Math.PI * 0.7, Math.PI * 0.7, Math.PI * 0.25)), hairM, [0, 0.0, 0.01], [], [1.0, 0.97, 1.0]);
    hd.add(once('stache', () => G.capsule(0.025, 0.12)), hairM, [0, -0.155, faceZ(0, -0.155) + 0.012], [0, 0, Math.PI / 2], 1);
  } else if (extra === 'bag') {
    S.lowerR.add(G.cube, M.leather, [0, -0.45, 0.02], [], [0.08, 0.26, 0.36]);
    S.lowerR.add(G.cube, M.gold, [0.045, -0.39, 0.02], [], [0.01, 0.04, 0.06]);
    S.lowerR.add(once('handle', () => G.ring(0.05, 0.012, Math.PI)), M.leather, [0, -0.32, 0.02], [0, Math.PI / 2, 0], 1);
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
    const sh = pivot(spine, sx * 0.33, 0.5, 0); fill(sh, up);
    const el = pivot(sh, 0, -0.22, 0); fill(el, low);
    sh.rotation.z = sx * 0.14;
    return { sh, el, sx };
  });
  const legs = [[-1, T.thighL, T.shinL], [1, T.thighR, T.shinR]].map(([sx, th, shn]) => {
    const hip = pivot(rig, sx * 0.12, PELVIS_Y, 0); fill(hip, th);
    const knee = pivot(hip, 0, -0.28, 0); fill(knee, shn);
    return { hip, knee };
  });
  const blob = new THREE.Mesh(G.shadow, M.shadow); blob.rotation.x = -Math.PI / 2; blob.position.y = 0.02; rig.add(blob);
  return { rig, pelvis, spine, head, eyes, arms, legs, blob };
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
}

export function setPersonName(g, name) {
  if (g.userData.label) { g.remove(g.userData.label); g.userData.label.material.map.dispose(); }
  const l = labelSprite(name, { size: 24, scale: 0.6 });
  l.position.y = 2.6;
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
  const phase = g.userData.phase || 0;
  const ph = t * 9 + phase;
  const s = Math.sin(ph), c = Math.cos(ph);
  const [L, R] = P.legs, [AL, AR] = P.arms;
  let pelvisY = PELVIS_Y, lean = 0, sway = 0, nod = 0, tilt = 0;
  if (state === 'walk') {
    L.hip.rotation.x = s * 0.55; R.hip.rotation.x = -s * 0.55;
    L.knee.rotation.x = Math.max(0, -c) * 0.75; R.knee.rotation.x = Math.max(0, c) * 0.75;
    AL.sh.rotation.x = -s * 0.55; AR.sh.rotation.x = s * 0.55;
    AL.el.rotation.x = -0.3 - Math.max(0, s) * 0.3; AR.el.rotation.x = -0.3 - Math.max(0, -s) * 0.3;
    AL.sh.rotation.z = -0.14; AR.sh.rotation.z = 0.14;
    pelvisY += Math.abs(c) * 0.04; lean = 0.05; sway = s * 0.08; tilt = s * 0.05; nod = Math.abs(c) * 0.04;
  } else if (state === 'sit' || state === 'bike') {
    const bike = state === 'bike';
    const pedal = bike ? s * 0.45 : 0;
    L.hip.rotation.x = -1.4 + pedal; R.hip.rotation.x = -1.4 - pedal;
    L.knee.rotation.x = 1.4 - pedal * 0.8; R.knee.rotation.x = 1.4 + pedal * 0.8;
    // руки на клавиатуре или на руле
    const type = bike ? 0 : 1;
    AL.sh.rotation.x = -0.9 + type * Math.sin(t * 9) * 0.04; AR.sh.rotation.x = -0.9 + type * Math.cos(t * 11) * 0.04;
    AL.el.rotation.x = -0.7; AR.el.rotation.x = -0.7;
    AL.sh.rotation.z = -0.25; AR.sh.rotation.z = 0.25;
    pelvisY = bike ? 1.0 : 0.68; lean = bike ? 0.22 : 0.06;
    nod = bike ? 0 : Math.sin(t * 1.3 + phase) * 0.04;
  } else {
    // стоит, дышит, иногда оглядывается
    const br = Math.sin(t * 2.2 + phase);
    L.hip.rotation.x = 0; R.hip.rotation.x = 0; L.knee.rotation.x = 0; R.knee.rotation.x = 0;
    AL.sh.rotation.x = br * 0.02; AR.sh.rotation.x = br * 0.02; AL.el.rotation.x = -0.15; AR.el.rotation.x = -0.15;
    AL.sh.rotation.z = -0.14 - br * 0.02; AR.sh.rotation.z = 0.14 + br * 0.02;
    pelvisY += br * 0.006;
    sway = Math.sin(t * 0.5 + phase * 2) * 0.25 * Math.max(0, Math.sin(t * 0.21 + phase));
    tilt = Math.sin(t * 0.7 + phase) * 0.05;
  }
  P.pelvis.position.y = pelvisY;
  for (const leg of P.legs) leg.hip.position.y = pelvisY;
  P.spine.rotation.x = lean;
  P.spine.rotation.y = state === 'walk' ? sway : 0;
  P.head.rotation.y = state === 'walk' ? -sway * 0.6 : sway;
  P.head.rotation.x = nod;
  P.head.rotation.z = tilt;
  // моргание: раз в несколько секунд на долю секунды
  const blink = ((t + phase * 3) % 4.3) < 0.13;
  P.eyes.scale.y = blink ? 0.12 : 1;
  P.blob.visible = state !== 'bike';
}

/** Совместимость: шаг походки */
export const animateWalk = (g, t, moving) => animatePerson(g, t, moving ? 'walk' : 'idle');

/** Спрятать фигуру (например, когда герой в машине) */
export function setPersonVisible(g, on) {
  if (g.userData.parts) g.userData.parts.rig.visible = on;
}
