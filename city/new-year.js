// Новогодний двор у бизнес-центра: каждый год сам включается 20 декабря и выключается после 15 января
// (решает BlockoBossWall.newYearOn; руководитель может выключить галочкой).
//
// Что появляется:
//  - деревья на площади и на улицах города становятся ёлками с заснеженными макушками; на площади — немного игрушек и огоньков;
//  - во дворе перед входом — большая ёлка: игрушки, гирлянда спиралью, звезда, подарки под ней, снежный круг;
//  - у входа — две маленькие ёлки, снеговик и горка подарков; дальше по двору — второй снеговик с подарками;
//  - лёгкий снег на площади и на живой изгороди;
//  - на здании — тёплая гирлянда по краю крыши и козырька, венки на столбах у входа.
// Вечером огоньки ярче, звезда светится, под ёлкой — тёплый свет (один источник на весь двор).
//
// Бережём слабые ноутбуки: почти всё — InstancedMesh с общими материалами, огоньки без настоящих источников света,
// строится только в сезон, вне сезона не стоит ничего.
import { THREE, mat } from './city-kit.js';

const Office = window.BlockoCityOffice;
const { FH, SLAB } = Office.TOWER;
const DOOR_W = 6; // как в city-tower.js

// ---------- общие детали ----------
const SNOW = [0.95, 0.97, 1.0], PINE = [0.11, 0.34, 0.2], PINE2 = [0.09, 0.28, 0.17], BARK = [0.36, 0.25, 0.16];
const BALLS = [0xdc2626, 0xb91c1c, 0xf59e0b, 0xfbbf24, 0xe5e7eb, 0x2563eb, 0x7c3aed];
const WARM = new THREE.Color(1.0, 0.78, 0.45);

/** Склеить несколько геометрий в одну с цветами вершин: colorAt(y, part) → [r, g, b] */
function merge(parts) {
  const list = parts.map((p) => {
    const g = p.geo.index ? p.geo.toNonIndexed() : p.geo;
    g.computeVertexNormals();
    return { g, p };
  });
  const n = list.reduce((s, it) => s + it.g.attributes.position.count, 0);
  const pos = new Float32Array(n * 3), nor = new Float32Array(n * 3), col = new Float32Array(n * 3);
  let o = 0;
  for (const { g, p } of list) {
    const P = g.attributes.position, N = g.attributes.normal;
    for (let i = 0; i < P.count; i++, o++) {
      pos[o * 3] = P.getX(i); pos[o * 3 + 1] = P.getY(i); pos[o * 3 + 2] = P.getZ(i);
      nor[o * 3] = N.getX(i); nor[o * 3 + 1] = N.getY(i); nor[o * 3 + 2] = N.getZ(i);
      const c = p.color(P.getY(i));
      col[o * 3] = c[0]; col[o * 3 + 1] = c[1]; col[o * 3 + 2] = c[2];
    }
    g.dispose();
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
  geo.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  return geo;
}

/**
 * Ёлка высотой 1 (низ — 0): ярусы-конусы, макушка каждого яруса в снегу.
 * tiers — [радиус, высота, низ яруса]; trunk — ствол снизу.
 */
const FIR = [[0.42, 0.4, 0.16], [0.34, 0.36, 0.38], [0.25, 0.32, 0.58], [0.15, 0.26, 0.76]];
// большая ёлка: высокий ствол (низ веток на 2,4 м — к подаркам можно подойти), семь ярусов с лапами
const BIG = [[0.34, 0.2, 0.17], [0.3, 0.19, 0.29], [0.26, 0.18, 0.41], [0.22, 0.17, 0.52], [0.18, 0.16, 0.63], [0.13, 0.15, 0.73], [0.085, 0.15, 0.83]];
const TIP = [0.2, 0.5, 0.3];
function firGeo(tiers, { seg = 7, trunk = true, paws = false, trunkR = 0.035 } = {}) {
  const parts = tiers.map(([r, h, y0], k) => {
    const s = paws ? seg * 2 : seg;
    const geo = new THREE.ConeGeometry(r, h, s, paws ? 3 : 2, true);
    if (paws) {
      // лапы: край яруса зубцами, кончики чуть опущены, середина неровная
      const P = geo.attributes.position;
      for (let i = 0; i < P.count; i++) {
        const x = P.getX(i), y = P.getY(i), z = P.getZ(i);
        if (Math.abs(y + h / 2) < 1e-6) {
          const idx = Math.round(((Math.atan2(z, x) + Math.PI * 2) % (Math.PI * 2)) / (Math.PI * 2 / s));
          if (idx % 2) { P.setX(i, x * 0.8); P.setZ(i, z * 0.8); P.setY(i, y + h * 0.05); } else P.setY(i, y - h * 0.07);
        } else if (y < h / 2 - 1e-6) { const j = 1 + 0.06 * Math.sin(i * 12.9898); P.setX(i, x * j); P.setZ(i, z * j); }
      }
    }
    geo.rotateY(k * 0.45); geo.translate(0, y0 + h / 2, 0);
    const green = k % 2 ? PINE2 : PINE;
    return { geo, color: (y) => (y > y0 + h * 0.62 ? SNOW : paws && y < y0 + h * 0.08 ? TIP : green) };
  });
  if (trunk) {
    const th = tiers[0][2] + 0.04;
    const geo = new THREE.CylinderGeometry(trunkR * 0.7, trunkR, th, 8, 1, true); geo.translate(0, th / 2, 0);
    parts.push({ geo, color: () => BARK });
  }
  return merge(parts);
}
/** Точка на «юбке» яруса ёлки (для игрушек и огоньков), высота ёлки 1 */
function onFir(tiers, rnd, out = 1.02) {
  const [r, h, y0] = tiers[Math.floor(rnd() * tiers.length)];
  const t = 0.12 + rnd() * 0.6; // доля высоты яруса снизу
  const rad = r * (1 - t) * out;
  const a = rnd() * Math.PI * 2;
  return { x: Math.cos(a) * rad, y: y0 + t * h, z: Math.sin(a) * rad };
}
/** Радиус силуэта ёлки на высоте y (для спирали гирлянды) */
function firRadius(tiers, y) {
  let best = 0;
  for (const [r, h, y0] of tiers) if (y >= y0 && y <= y0 + h) best = Math.max(best, r * (1 - (y - y0) / h));
  return best;
}

/** Общие материалы и сборщики (огоньки, шары, подарки) — для двора и для офиса внутри */
function makeKit(plane) {
  const geos = [], mats = [];
  const keep = (x) => { if (x.isBufferGeometry) geos.push(x); else mats.push(x); return x; };

  // огоньки: две группы мигают в противофазе; общие материалы для двора и здания (у здания — со срезом)
  const bulbGeo = keep(new THREE.SphereGeometry(1, 6, 4));
  const bulbA = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  const bulbB = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  const bulbAc = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, clippingPlanes: plane ? [plane] : null }));
  const bulbBc = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, clippingPlanes: plane ? [plane] : null }));
  const ballGeo = keep(new THREE.SphereGeometry(1, 10, 7));
  const ballMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.55, roughness: 0.22 }));
  const firMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.92, flatShading: true }));
  const boxGeo = keep(new THREE.BoxGeometry(1, 1, 1)); boxGeo.translate(0, 0.5, 0);
  const giftMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }));
  const ribbonMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.35 }));
  const starMat = keep(new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xffc94a, emissiveIntensity: 0.5, metalness: 0.6, roughness: 0.25 }));

  /** Огоньки: list — [{x,y,z,r,c}] → две InstancedMesh (мигают по очереди) */
  function bulbs(parent, list, clip) {
    const halves = [list.filter((_, k) => k % 2 === 0), list.filter((_, k) => k % 2 === 1)];
    const o = new THREE.Object3D(), c = new THREE.Color();
    halves.forEach((part, h) => {
      if (!part.length) return;
      const im = new THREE.InstancedMesh(bulbGeo, clip ? (h ? bulbBc : bulbAc) : (h ? bulbB : bulbA), part.length);
      part.forEach((b, k) => {
        o.position.set(b.x, b.y, b.z); o.scale.setScalar(b.r || 0.06); o.updateMatrix(); im.setMatrixAt(k, o.matrix);
        im.setColorAt(k, c.set(b.c || WARM));
      });
      im.frustumCulled = false; parent.add(im);
    });
  }
  /** Игрушки: [{x,y,z,r,c}] → одна InstancedMesh */
  function balls(parent, list) {
    if (!list.length) return;
    const im = new THREE.InstancedMesh(ballGeo, ballMat, list.length);
    const o = new THREE.Object3D(), c = new THREE.Color();
    list.forEach((b, k) => { o.position.set(b.x, b.y, b.z); o.scale.setScalar(b.r); o.updateMatrix(); im.setMatrixAt(k, o.matrix); im.setColorAt(k, c.set(b.c)); });
    im.castShadow = true; parent.add(im);
  }
  const giftMeshes = [];
  // ---------- подарки: упаковка с рисунком, крышка, лента крест-накрест с четырёх сторон, пышный бант ----------
  // Рисунки — серые на белом: цвет упаковки задаёт каждая коробка (instanceColor), рисунок остаётся тоном темнее
  const PAPERS = ['plain', 'stripes', 'dots', 'stars', 'flakes'];
  const paperMats = new Map();
  function paperMat(kind) {
    if (paperMats.has(kind)) return paperMats.get(kind);
    let map = null;
    if (kind !== 'plain') {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const x = c.getContext('2d');
      x.fillStyle = '#ffffff'; x.fillRect(0, 0, 128, 128);
      x.fillStyle = 'rgba(0,0,0,0.22)'; x.strokeStyle = 'rgba(255,255,255,0.0)';
      if (kind === 'stripes') { x.save(); x.translate(64, 64); x.rotate(Math.PI / 4); for (let k = -6; k <= 6; k++) x.fillRect(k * 22 - 5, -120, 10, 240); x.restore(); }
      if (kind === 'dots') for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) { x.beginPath(); x.arc(16 + i * 32 + (j % 2) * 16, 16 + j * 32, 6, 0, Math.PI * 2); x.fill(); }
      const star = (cx, cy, r) => { x.beginPath(); for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? r * 0.42 : r; x.lineTo(cx + Math.cos(a) * rr, cy + Math.sin(a) * rr); } x.closePath(); x.fill(); };
      if (kind === 'stars') { x.fillStyle = 'rgba(255,214,90,0.9)'; for (const [cx, cy] of [[24, 26], [88, 18], [60, 70], [20, 102], [104, 92]]) star(cx, cy, 11); }
      if (kind === 'flakes') {
        x.strokeStyle = 'rgba(255,255,255,0.95)'; x.lineWidth = 3; x.lineCap = 'round';
        for (const [cx, cy] of [[30, 30], [96, 40], [62, 92], [18, 104], [108, 108]]) for (let k = 0; k < 3; k++) { const a = (k * Math.PI) / 3; x.beginPath(); x.moveTo(cx - Math.cos(a) * 11, cy - Math.sin(a) * 11); x.lineTo(cx + Math.cos(a) * 11, cy + Math.sin(a) * 11); x.stroke(); }
      }
      map = new THREE.CanvasTexture(c); map.colorSpace = THREE.SRGBColorSpace; map.wrapS = map.wrapT = THREE.RepeatWrapping; map.anisotropy = 4;
    }
    const m = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, map, roughness: kind === 'plain' ? 0.35 : 0.6, metalness: kind === 'plain' ? 0.15 : 0 }));
    paperMats.set(kind, m);
    return m;
  }
  const loopGeo = keep(new THREE.TorusGeometry(1, 0.34, 8, 18));
  /** list — [{x, z, y?, w, d, h, rot, c, rc, pat}] */
  function gifts(parent, list) {
    if (!list.length) return;
    const o = new THREE.Object3D(), c = new THREE.Color();
    for (const pat of PAPERS) {
      const part = list.filter((g) => (g.pat || 'plain') === pat);
      if (!part.length) continue;
      // коробка и крышка (крышка чуть шире, тот же цвет)
      const im = new THREE.InstancedMesh(boxGeo, paperMat(pat), part.length * 2);
      part.forEach((g, k) => {
        const y = 0.03 + (g.y || 0), lid = Math.min(0.16, g.h * 0.16);
        o.position.set(g.x, y, g.z); o.rotation.set(0, g.rot, 0); o.scale.set(g.w, g.h - lid, g.d); o.updateMatrix(); im.setMatrixAt(k * 2, o.matrix);
        o.position.set(g.x, y + g.h - lid, g.z); o.scale.set(g.w + 0.05, lid, g.d + 0.05); o.updateMatrix(); im.setMatrixAt(k * 2 + 1, o.matrix);
        c.set(g.c); im.setColorAt(k * 2, c); im.setColorAt(k * 2 + 1, c);
      });
      im.castShadow = true; im.receiveShadow = true; parent.add(im);
      giftMeshes.push(im); // по подаркам можно нажать: откроется новогодний подарок
    }
    // ленты (две полосы на все стороны и крышку) и бант: две петли, узелок
    const rib = new THREE.InstancedMesh(boxGeo, ribbonMat, list.length * 3);
    const bows = new THREE.InstancedMesh(loopGeo, ribbonMat, list.length * 2);
    list.forEach((g, k) => {
      const y = 0.03 + (g.y || 0), e = 0.07, rw = Math.min(g.w, g.d) * 0.14;
      o.position.set(g.x, y - 0.005, g.z); o.rotation.set(0, g.rot, 0);
      o.scale.set(g.w + e, g.h + 0.02, rw); o.updateMatrix(); rib.setMatrixAt(k * 3, o.matrix);
      o.scale.set(rw, g.h + 0.02, g.d + e); o.updateMatrix(); rib.setMatrixAt(k * 3 + 1, o.matrix);
      const bw = Math.min(g.w, g.d) * 0.2;
      o.position.set(g.x, y + g.h + 0.01, g.z); o.rotation.set(0, g.rot, 0); o.scale.set(bw * 0.9, bw * 0.55, bw * 0.9); o.updateMatrix(); rib.setMatrixAt(k * 3 + 2, o.matrix);
      for (const s of [-1, 1]) {
        // петля банта стоит на крышке и наклонена в сторону
        const q = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, g.rot, 0));
        const off = new THREE.Vector3(s * bw * 0.95, bw * 0.75, 0).applyQuaternion(q);
        o.position.set(g.x + off.x, y + g.h + off.y, g.z + off.z);
        o.rotation.set(0, g.rot, s * 0.55); o.scale.set(bw * 0.85, bw * 0.75, bw * 0.75); o.updateMatrix();
        bows.setMatrixAt(k * 2 + (s > 0 ? 1 : 0), o.matrix);
      }
      c.set(g.rc);
      for (let q = 0; q < 3; q++) rib.setColorAt(k * 3 + q, c);
      bows.setColorAt(k * 2, c); bows.setColorAt(k * 2 + 1, c);
    });
    rib.castShadow = true; bows.castShadow = true;
    parent.add(rib, bows);
    giftMeshes.push(rib, bows);
  }
  let seed = 2026;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  // сочетания упаковки и ленты: красное с золотом, белое с красным, синее с серебром, зелёное с красным, золото с бордо
  const WRAPS = [[0xc81e1e, 0xf6c453, 'stars'], [0xf8fafc, 0xd11f2a, 'plain'], [0x1e3a8a, 0xe5e7eb, 'flakes'], [0x166534, 0xd11f2a, 'stripes'], [0xe8b44a, 0x7f1d1d, 'plain'], [0x9f1239, 0xf8fafc, 'dots'], [0xf8fafc, 0x166534, 'stripes'], [0x312e81, 0xf6c453, 'stars']];
  /** Горка подарков по кругу: от r1 до r2 от центра, размер от s1 до s2 */
  const giftPile = (x, z, n, r1, r2, s1, s2) => {
    const out = [];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd() * 0.35, r = r1 + rnd() * (r2 - r1);
      const w = s1 + rnd() * (s2 - s1), [c, rc, pat] = WRAPS[(k + Math.floor(rnd() * 3)) % WRAPS.length];
      out.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, w, d: w * (0.75 + rnd() * 0.4), h: w * (0.6 + rnd() * 0.55), rot: a + (rnd() - 0.5) * 0.6, c, rc, pat });
    }
    return out;
  };

  return { keep, bulbGeo, bulbA, bulbB, bulbAc, bulbBc, ballGeo, ballMat, firMat, boxGeo, giftMat, ribbonMat, starMat, bulbs, balls, gifts, giftMeshes, rnd, pick, WRAPS, giftPile };
}

/**
 * opts: plazaTrees — [{ g, x, z, s, wall }] (обычные деревья площади), cityCrowns — InstancedMesh крон в городе,
 * walls — столкновения, tower — бизнес-центр (W, D, levels(), group, plane), plaza — половина стороны площади.
 */
export function makeNewYear(scene, { plazaTrees, cityCrowns, walls, tower, plaza }) {
  let built = false, on = false, layoutKey = '';
  const root = new THREE.Group(); root.visible = false; scene.add(root); // двор: виден и с улицы, и из окон
  let yard = null, building = null; // перестраиваются, если здание выросло
  let cityFirs = null, plazaFirs = null;
  const ownWalls = [];
  const K = makeKit(tower.plane);
  const { keep, bulbGeo, bulbA, bulbB, bulbAc, bulbBc, ballGeo, ballMat, firMat, boxGeo, ribbonMat, starMat, bulbs, balls, gifts, giftMeshes, rnd, pick, WRAPS, giftPile } = K;
  let light = null, starGlow = null;

  /** Снеговик: три кома, глаза, морковка, шарф и шляпа */
  function snowman(x, z, rot) {
    const g = new THREE.Group();
    const snow = keep(mat(0xf8fafc, { roughness: 1 }));
    const r = [0.62, 0.45, 0.32];
    let y = 0;
    r.forEach((rr, k) => { const m = new THREE.Mesh(ballGeo, snow); y += k ? rr * 1.6 : rr * 0.9; m.position.y = y; m.scale.setScalar(rr); m.castShadow = true; g.add(m); if (k < 2) y += rr * 0.2; });
    const headY = y;
    const black = mat(0x111827, { roughness: 0.6 });
    for (const sx of [-1, 1]) { const e = new THREE.Mesh(ballGeo, black); e.scale.setScalar(0.045); e.position.set(sx * 0.11, headY + 0.08, 0.28); g.add(e); }
    for (const by of [0.0, 0.18, 0.36]) { const b = new THREE.Mesh(ballGeo, black); b.scale.setScalar(0.05); b.position.set(0, headY - 0.62 + by, 0.43 - by * 0.25); g.add(b); }
    const nose = new THREE.Mesh(keep(new THREE.ConeGeometry(0.06, 0.32, 8)), mat(0xf97316, { roughness: 0.6 })); nose.rotation.x = Math.PI / 2; nose.position.set(0, headY, 0.44); g.add(nose);
    const scarf = new THREE.Mesh(keep(new THREE.TorusGeometry(0.3, 0.08, 6, 16)), mat(0xdc2626, { roughness: 0.8 })); scarf.rotation.x = Math.PI / 2; scarf.position.y = headY - 0.27; g.add(scarf);
    const tail = new THREE.Mesh(boxGeo, mat(0xdc2626, { roughness: 0.8 })); tail.scale.set(0.12, 0.38, 0.05); tail.position.set(0.17, headY - 0.62, 0.27); tail.rotation.z = 0.2; g.add(tail);
    const brim = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.34, 0.34, 0.04, 16)), black); brim.position.y = headY + 0.27; g.add(brim);
    const hat = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.22, 0.22, 0.38, 16)), black); hat.position.y = headY + 0.47; g.add(hat);
    const band = new THREE.Mesh(keep(new THREE.CylinderGeometry(0.225, 0.225, 0.07, 16)), mat(0xb91c1c)); band.position.y = headY + 0.33; g.add(band);
    g.position.set(x, 0.03, z); g.rotation.y = rot;
    return g;
  }

  /** Снег на площади: пятнами, вокруг здания (внутри лобби снега нет) */
  function snowTex() {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const ctx = c.getContext('2d');
    ctx.clearRect(0, 0, 256, 256);
    for (let k = 0; k < 140; k++) {
      const x = rnd() * 256, y = rnd() * 256, r = 10 + rnd() * 34;
      const gr = ctx.createRadialGradient(x, y, 0, x, y, r);
      gr.addColorStop(0, 'rgba(255,255,255,0.75)'); gr.addColorStop(1, 'rgba(255,255,255,0)');
      ctx.fillStyle = gr;
      for (const dx of [-256, 0, 256]) for (const dy of [-256, 0, 256]) { ctx.save(); ctx.translate(dx, dy); ctx.fillRect(x - r, y - r, r * 2, r * 2); ctx.restore(); }
    }
    const t = new THREE.CanvasTexture(c); t.wrapS = t.wrapT = THREE.RepeatWrapping; t.colorSpace = THREE.SRGBColorSpace;
    return t;
  }
  let snowT = null;

  // ---------- ёлки вместо деревьев (строятся один раз) ----------
  function buildTrees() {
    // город: те же места и размеры, что у крон
    if (cityCrowns) {
      const geo = keep(firGeo(FIR, { seg: 6, trunk: false }));
      geo.scale(5.6, 7.6, 5.6); geo.translate(0, 1.3, 0);
      cityFirs = new THREE.InstancedMesh(geo, firMat, cityCrowns.count);
      cityFirs.instanceMatrix.copy(cityCrowns.instanceMatrix);
      const c = new THREE.Color();
      for (let k = 0; k < cityCrowns.count; k++) cityFirs.setColorAt(k, c.setScalar(0.82 + rnd() * 0.3));
      cityFirs.matrixAutoUpdate = false; cityFirs.visible = false;
      scene.add(cityFirs);
    }
    // площадь: ёлки с несколькими игрушками и огоньками
    const geo = keep(firGeo(FIR));
    plazaFirs = new THREE.Group(); plazaFirs.visible = false; scene.add(plazaFirs);
    const im = new THREE.InstancedMesh(geo, firMat, plazaTrees.length);
    const o = new THREE.Object3D();
    const ornaments = [], lights = [];
    plazaTrees.forEach((t, k) => {
      const H = 6.2 * t.s;
      o.position.set(t.x, 0.03, t.z); o.rotation.set(0, rnd() * 6, 0); o.scale.set(H, H, H); o.updateMatrix(); im.setMatrixAt(k, o.matrix);
      for (let q = 0; q < 9; q++) { const p = onFir(FIR, rnd); ornaments.push({ x: t.x + p.x * H, y: p.y * H, z: t.z + p.z * H, r: 0.12 * t.s, c: pick(BALLS) }); }
      for (let q = 0; q < 14; q++) { const p = onFir(FIR, rnd, 1.04); lights.push({ x: t.x + p.x * H, y: p.y * H, z: t.z + p.z * H, r: 0.05 }); }
    });
    im.castShadow = true; im.receiveShadow = true; plazaFirs.add(im);
    balls(plazaFirs, ornaments);
    bulbs(plazaFirs, lights, false);
  }

  // ---------- двор и здание: зависят от размера здания ----------
  function disposeGroup(g) { if (!g) return; g.parent && g.parent.remove(g); g.traverse((x) => { if (x.isInstancedMesh) x.dispose(); }); }
  function layout() {
    const W = tower.W, D = tower.D, n = tower.levels ? tower.levels() : 1;
    const key = `${W}|${D}|${n}`;
    if (key === layoutKey) return;
    layoutKey = key;
    disposeGroup(yard); disposeGroup(building); giftMeshes.length = 0;
    for (const r of ownWalls) { const i = walls.indexOf(r); if (i >= 0) walls.splice(i, 1); }
    ownWalls.length = 0;
    yard = new THREE.Group(); root.add(yard);
    const front = D / 2;
    const rect = (x, z, w, d) => { const r = { x1: x - w / 2, z1: z - d / 2, x2: x + w / 2, z2: z + d / 2, off: !on }; walls.push(r); ownWalls.push(r); };

    // свободное место во дворе: не на дорожке к двери, не впритык к деревьям площади и к живой изгороди
    const free = (x, z, r) => Math.abs(x) > 4 + r && Math.abs(x) < plaza - 1.5 - r && z > front + 2 + r && z < plaza - 1.5 - r
      && plazaTrees.every((t) => Math.hypot(t.x - x, t.z - z) > r + 1.6 * t.s);
    const spot = (cands, r) => cands.find(([x, z]) => free(x, z, r)) || cands[0];
    // большая ёлка во дворе: сбоку от дорожки ко входу
    const [bx, bz] = spot([[12, front + 12], [-12, front + 12], [12, front + 10], [-12, front + 10], [18, front + 9], [-18, front + 9]].map(([x, z]) => [x, Math.min(z, plaza - 7)]), 5.6);
    const H = 14;
    const big = new THREE.Mesh(keep(firGeo(BIG, { seg: 11, paws: true, trunkR: 0.034 })), firMat);
    big.scale.setScalar(H); big.position.set(bx, 0.03, bz); big.castShadow = true; big.receiveShadow = true; yard.add(big);
    // снежный круг под ёлкой и низкая белая ограда-бортик
    const skirt = new THREE.Mesh(keep(new THREE.CylinderGeometry(5.4, 5.6, 0.14, 40)), keep(mat(0xf1f5f9, { roughness: 1 })));
    skirt.position.set(bx, 0.07, bz); skirt.receiveShadow = true; yard.add(skirt);
    // игрушки: шары разных размеров по всем ярусам, чаще — на концах лап
    const orn = [];
    for (let q = 0; q < 120; q++) { const p = onFir(BIG, rnd, 1.0); orn.push({ x: bx + p.x * H, y: p.y * H, z: bz + p.z * H, r: 0.18 + rnd() * 0.2, c: pick(BALLS) }); }
    // золотые бусы второй спиралью
    for (let k = 0; k < 180; k++) {
      const t = k / 180, y = 0.2 + t * 0.7, r = firRadius(BIG, y) * 1.0;
      if (r <= 0.01) continue;
      const a = -t * Math.PI * 2 * 5 + 1.3;
      orn.push({ x: bx + Math.cos(a) * r * H, y: y * H - 0.15, z: bz + Math.sin(a) * r * H, r: 0.075, c: 0xf6c453 });
    }
    balls(yard, orn);
    // гирлянда спиралью: семь витков снизу вверх, тёплые огоньки и немного цветных
    const lights = [];
    const N = 300;
    for (let k = 0; k < N; k++) {
      const t = k / N, y = 0.18 + t * 0.76;
      const r = firRadius(BIG, y) * 1.03;
      if (r <= 0.01) continue;
      const a = t * Math.PI * 2 * 7;
      lights.push({ x: bx + Math.cos(a) * r * H, y: y * H, z: bz + Math.sin(a) * r * H, r: 0.085, c: k % 7 === 3 ? 0xff6b6b : k % 7 === 5 ? 0x9ad1ff : WARM });
    }
    bulbs(yard, lights, false);
    // звезда на макушке: две скрещённые, видна со всех сторон, вокруг — мягкое сияние
    const shape = new THREE.Shape();
    for (let k = 0; k < 10; k++) { const a = Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 0.42 : 1.05; const px = Math.cos(a) * r, py = Math.sin(a) * r; if (k) shape.lineTo(px, py); else shape.moveTo(px, py); }
    const starGeo = keep(new THREE.ExtrudeGeometry(shape, { depth: 0.16, bevelEnabled: true, bevelThickness: 0.06, bevelSize: 0.06, bevelSegments: 1 }));
    starGeo.translate(0, 0, -0.08);
    for (const ry of [0, Math.PI / 2]) { const s = new THREE.Mesh(starGeo, starMat); s.position.set(bx, H + 0.75, bz); s.rotation.y = ry; yard.add(s); }
    if (!starGlow) {
      const c = document.createElement('canvas'); c.width = c.height = 128;
      const x = c.getContext('2d'), rg = x.createRadialGradient(64, 64, 0, 64, 64, 64);
      rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(0.3, 'rgba(255,255,255,0.35)'); rg.addColorStop(1, 'rgba(255,255,255,0)');
      x.fillStyle = rg; x.fillRect(0, 0, 128, 128);
      starGlow = new THREE.SpriteMaterial({ map: new THREE.CanvasTexture(c), color: 0xffd27a, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false });
      keep(starGlow);
    }
    const halo = new THREE.Sprite(starGlow); halo.scale.setScalar(5); halo.position.set(bx, H + 0.75, bz); yard.add(halo);
    // подарки под ёлкой: крупные, в два кольца вокруг ствола (ветки — выше человеческого роста, можно подойти)
    let list = giftPile(bx, bz, 9, 1.4, 2.2, 0.9, 1.4).concat(giftPile(bx, bz, 11, 2.7, 3.7, 0.75, 1.2));
    for (const gft of list) rect(gft.x, gft.z, gft.w * 0.9, gft.w * 0.9);
    // у входа: большой белый подарок с красной лентой и красивая горка вокруг
    const gx = -(DOOR_W / 2 + 4.6), gz = front + 5.8;
    const entry = [{ x: gx, z: gz, w: 1.55, d: 1.55, h: 1.4, rot: 0.25, c: 0xf8fafc, rc: 0xd11f2a, pat: 'plain' }];
    const around = [[1.25, 0.4, 0.95], [-1.3, 0.2, 0.8], [0.2, 1.35, 0.9], [-0.9, -1.15, 0.85], [1.05, -1.05, 0.7], [-1.45, 1.05, 0.65], [1.6, 1.1, 0.6]];
    around.forEach(([dx, dz, w], k) => { const [c, rc, pat] = WRAPS[(k + 1) % WRAPS.length]; entry.push({ x: gx + dx, z: gz + dz, w, d: w * (0.8 + rnd() * 0.3), h: w * (0.75 + rnd() * 0.4), rot: rnd() * Math.PI, c, rc, pat }); });
    // маленький подарок сверху на соседнем
    entry.push({ x: gx + 1.25, z: gz + 0.4, y: entry[1].h, w: 0.5, d: 0.5, h: 0.42, rot: 0.6, c: 0xe8b44a, rc: 0x7f1d1d, pat: 'plain' });
    list = list.concat(entry);
    const s1x = DOOR_W / 2 + 5.4, s1z = front + 5.6;
    yard.add(snowman(s1x, s1z, -0.5));
    // дальше по двору, по другую сторону дорожки от ёлки, — второй снеговик: лицом ко входу, подарки у ног
    const side = bx > 0 ? -1 : 1;
    const [s2x, s2z] = spot([[side * 11, front + 15], [side * 9, front + 12], [side * 16, front + 11], [side * 8, front + 19]].map(([x, z]) => [x, Math.min(z, plaza - 4)]), 2.4);
    const face = Math.atan2(0 - s2x, front + 3 - s2z); // нос снеговика смотрит по +z
    yard.add(snowman(s2x, s2z, face));
    const fx = Math.sin(face), fz = Math.cos(face);
    const p2 = giftPile(s2x + fx * 1.2, s2z + fz * 1.2, 4, 0.3, 0.7, 0.5, 0.75);
    list = list.concat(p2);
    gifts(yard, list);
    const small = keep(firGeo(FIR));
    const sm = new THREE.InstancedMesh(small, firMat, 2);
    const o = new THREE.Object3D(), sl = [], so = [];
    [-1, 1].forEach((sx, k) => {
      const x = sx * (DOOR_W / 2 + 3.3), z = front + 1.1, h = 2.6;
      o.position.set(x, 0.03, z); o.rotation.set(0, k, 0); o.scale.setScalar(h); o.updateMatrix(); sm.setMatrixAt(k, o.matrix);
      for (let q = 0; q < 16; q++) { const p = onFir(FIR, rnd, 1.05); sl.push({ x: x + p.x * h, y: p.y * h, z: z + p.z * h, r: 0.035 }); }
      for (let q = 0; q < 6; q++) { const p = onFir(FIR, rnd); so.push({ x: x + p.x * h, y: p.y * h, z: z + p.z * h, r: 0.07, c: pick(BALLS) }); }
      rect(x, z, 1.1, 1.1);
    });
    sm.castShadow = true; yard.add(sm);
    bulbs(yard, sl, false); balls(yard, so);
    // столкновения: ствол, снеговики, горки подарков (под ёлку можно зайти между подарками)
    rect(bx, bz, 1.2, 1.2); rect(gx + 0.1, gz + 0.1, 3.6, 3.4); rect(s1x, s1z, 1.3, 1.3); rect(s2x, s2z, 1.3, 1.3); rect(s2x + fx * 1.2, s2z + fz * 1.2, 1.6, 1.6);
    // тёплый свет от ёлки вечером — один на весь двор, без теней
    light = new THREE.PointLight(0xffc98a, 0, 24, 2); light.position.set(bx, 2.2, bz + 2.5); yard.add(light);

    // снег: пятнами по площади, вокруг здания; шапки на живой изгороди
    if (!snowT) snowT = snowTex();
    const snowM = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, map: snowT, transparent: true, depthWrite: false, roughness: 1, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2 }));
    const P = plaza, hw = W / 2 + 0.6, hd = D / 2 + 0.6;
    for (const [x1, z1, x2, z2] of [[-P, -P, P, -hd], [-P, hd, P, P], [-P, -hd, -hw, hd], [hw, -hd, P, hd]]) {
      if (x2 - x1 < 0.5 || z2 - z1 < 0.5) continue;
      const g = new THREE.PlaneGeometry(x2 - x1, z2 - z1); keep(g);
      const uv = g.attributes.uv; for (let k = 0; k < uv.count; k++) uv.setXY(k, (x1 + uv.getX(k) * (x2 - x1)) / 14, (z1 + uv.getY(k) * (z2 - z1)) / 14);
      const m = new THREE.Mesh(g, snowM); m.rotation.x = -Math.PI / 2; m.position.set((x1 + x2) / 2, 0.045, (z1 + z2) / 2); m.receiveShadow = true; yard.add(m);
    }
    const cap = keep(mat(0xf8fafc, { roughness: 1 }));
    for (const [w, d, x, z] of [[P * 2 + 2, 1.25, 0, -P], [P * 2 + 2, 1.25, 0, P], [1.25, P * 2, -P, 0], [1.25, P * 2, P, 0]]) {
      const m = new THREE.Mesh(boxGeo, cap); m.scale.set(w, 0.12, d); m.position.set(x, 1.1, z); yard.add(m);
    }

    // здание: гирлянда по краю крыши и козырька, венки на столбах у входа (режется срезом, как само здание)
    building = new THREE.Group(); tower.group.add(building);
    const roofY = Office.levelY(n) + FH - SLAB;
    const line = [];
    const edge = (ax, az, bx2, bz2, y, sag, step = 0.75) => {
      const len = Math.hypot(bx2 - ax, bz2 - az), cnt = Math.max(2, Math.round(len / step));
      for (let k = 0; k <= cnt; k++) {
        const t = k / cnt, seg = 3.6 / len; // провисает между креплениями через каждые 3,6 м
        const f = (t / seg) % 1;
        line.push({ x: ax + (bx2 - ax) * t, y: y - sag * Math.sin(Math.PI * f), z: az + (bz2 - az) * t, r: 0.07 });
      }
    };
    const ry = roofY + 0.95, ox = W / 2 + 0.33, oz = D / 2 + 0.33;
    edge(-ox, oz, ox, oz, ry, 0.35); edge(-ox, -oz, ox, -oz, ry, 0.35); edge(-ox, -oz, -ox, oz, ry, 0.35); edge(ox, -oz, ox, oz, ry, 0.35);
    // козырёк над входом: передний край и бока
    const cw = (DOOR_W + 4) / 2, cz1 = D / 2, cz2 = D / 2 + 3.42, cy = 4.93;
    edge(-cw - 0.05, cz2, cw + 0.05, cz2, cy, 0.22, 0.4);
    edge(-cw - 0.05, cz1 + 0.2, -cw - 0.05, cz2, cy, 0.18, 0.4); edge(cw + 0.05, cz1 + 0.2, cw + 0.05, cz2, cy, 0.18, 0.4);
    bulbs(building, line, true);
    // венки на столбах козырька: хвоя, красный бант, огоньки
    const wreathM = keep(new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.9, flatShading: true, clippingPlanes: [tower.plane] }));
    const bowM = keep(new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.5, clippingPlanes: [tower.plane] }));
    const ring = keep(new THREE.TorusGeometry(0.42, 0.15, 7, 18));
    const wl = [];
    for (const sx of [-1, 1]) {
      const x = sx * (DOOR_W / 2 + 1.8), z = D / 2 + 3.2 + 0.26, y = 3.4;
      const w = new THREE.Mesh(ring, wreathM); w.position.set(x, y, z); building.add(w);
      for (const s of [-1, 1]) { const b = new THREE.Mesh(boxGeo, bowM); b.scale.set(0.24, 0.16, 0.06); b.position.set(x + s * 0.13, y - 0.5, z + 0.12); b.rotation.z = s * 0.45; building.add(b); }
      const knot = new THREE.Mesh(boxGeo, bowM); knot.scale.set(0.09, 0.1, 0.08); knot.position.set(x, y - 0.5, z + 0.13); building.add(knot);
      for (let k = 0; k < 10; k++) { const a = (k / 10) * Math.PI * 2; wl.push({ x: x + Math.cos(a) * 0.42, y: y + Math.sin(a) * 0.42, z: z + 0.14, r: 0.035 }); }
      for (let k = 0; k < 5; k++) { const a = (k / 5) * Math.PI * 2 + 0.3; wl.push({ x: x + Math.cos(a) * 0.36, y: y + Math.sin(a) * 0.36, z: z + 0.16, r: 0.05, c: k % 2 ? 0xdc2626 : 0xfacc15 }); }
    }
    bulbs(building, wl, true);
    facadeStars(n, roofY);
    building.visible = on;
  }

  // ---------- звёзды и снежинки на фасаде: светятся неоном, плавно и вразнобой меняют цвет; видно с улицы ----------
  let flakeTex = null, sparkTex = null, stars = [];
  function glowTex(draw) {
    const c = document.createElement('canvas'); c.width = c.height = 256;
    const x = c.getContext('2d'); x.translate(128, 128); x.lineCap = 'round'; x.lineJoin = 'round';
    // мягкое свечение вокруг и яркая сердцевина линий
    x.shadowColor = 'rgba(255,255,255,0.9)'; x.shadowBlur = 22; x.strokeStyle = 'rgba(255,255,255,0.55)'; x.fillStyle = 'rgba(255,255,255,0.55)';
    draw(x, 14); x.shadowBlur = 6; x.strokeStyle = '#ffffff'; x.fillStyle = '#ffffff'; draw(x, 5);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
  }
  function facadeStars(n, roofY) {
    if (!flakeTex) {
      // снежинка: шесть лучей с веточками
      flakeTex = keep(glowTex((x, lw) => {
        x.lineWidth = lw;
        for (let k = 0; k < 6; k++) {
          x.save(); x.rotate((k * Math.PI) / 3);
          x.beginPath(); x.moveTo(0, 0); x.lineTo(0, -96);
          for (const [y, l] of [[-38, 22], [-62, 18], [-82, 11]]) { x.moveTo(0, y); x.lineTo(-l, y - l); x.moveTo(0, y); x.lineTo(l, y - l); }
          x.stroke(); x.restore();
        }
      }));
      // звезда-искра: четыре длинных луча
      sparkTex = keep(glowTex((x, lw) => {
        x.beginPath();
        for (let k = 0; k < 8; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 4, r = k % 2 ? 18 : 104; x.lineTo(Math.cos(a) * r, Math.sin(a) * r); }
        x.closePath(); x.lineWidth = lw * 0.6; x.stroke(); if (lw < 10) x.fill();
      }));
    }
    const W = tower.W, D = tower.D, keepOut = tower.facadeKeep ? tower.facadeKeep() : [];
    const top = roofY - 0.6, bottom = Office.levelY(1) + 0.4;
    // места в долях ширины и высоты фасада; размер в метрах: огромные, как цифра и маленькие
    const PLAN = [
      [-0.4, 0.78, 7.5, 'f'], [0.41, 0.55, 6.5, 'f'], [-0.33, 0.3, 4.2, 's'], [0.35, 0.18, 3.6, 'f'], [-0.44, 0.08, 2.4, 'f'],
      [0.44, 0.88, 3.2, 's'], [-0.2, 0.95, 2.0, 'f'], [0.22, 0.92, 1.6, 's'], [0.3, 0.38, 1.4, 's'], [-0.27, 0.6, 1.5, 's'],
      [0.46, 0.33, 1.2, 'f'], [-0.47, 0.45, 1.1, 's'],
    ];
    const list = [];
    for (const [fx, fy, size, kind] of PLAN) {
      const x = fx * W, y = bottom + fy * (top - bottom);
      const s = Math.min(size, (top - bottom) * 0.7);
      if (s < 0.8 || Math.abs(x) + s / 2 > W / 2 - 0.4) continue;
      const hit = keepOut.some((r) => x + s / 2 > r.x1 && x - s / 2 < r.x2 && y + s / 2 > r.y1 && y - s / 2 < r.y2);
      if (hit) continue;
      list.push({ x, y, s, kind, ph: rnd(), sp: 0.04 + rnd() * 0.06, rot: rnd() * Math.PI });
    }
    stars = [];
    for (const kind of ['f', 's']) {
      const part = list.filter((p) => p.kind === kind);
      if (!part.length) continue;
      const m = keep(new THREE.MeshBasicMaterial({ map: kind === 'f' ? flakeTex : sparkTex, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, clippingPlanes: [tower.plane] }));
      const im = new THREE.InstancedMesh(keep(new THREE.PlaneGeometry(1, 1)), m, part.length);
      const o = new THREE.Object3D(), c = new THREE.Color();
      part.forEach((p, k) => { o.position.set(p.x, p.y, D / 2 + 0.27); o.rotation.set(0, 0, p.rot); o.scale.setScalar(p.s); o.updateMatrix(); im.setMatrixAt(k, o.matrix); im.setColorAt(k, c.setHSL(p.ph, 0.8, 0.65)); });
      im.frustumCulled = false; im.renderOrder = 3; building.add(im);
      stars.push({ im, part });
    }
  }

  /** Включить или выключить оформление (сезон и галочка руководителя решаются снаружи) */
  function setOn(want) {
    want = !!want;
    if (want && !built) { built = true; buildTrees(); }
    if (want) layout();
    if (want === on) return;
    on = want;
    root.visible = on;
    if (building) building.visible = on;
    if (cityFirs) cityFirs.visible = on;
    if (cityCrowns) cityCrowns.visible = !on;
    if (plazaFirs) plazaFirs.visible = on;
    for (const t of plazaTrees) { t.g.visible = !on; }
    for (const r of ownWalls) r.off = !on;
  }
  /** Каждый кадр: огоньки мигают, вечером ярче, звезда и свет под ёлкой */
  function update(night, t) {
    if (!on) return;
    layout(); // здание выросло — двор и гирлянды подстроятся
    const nb = Math.max(0, Math.min(1, (night - 0.35) / 0.4));
    const base = 0.55 + 0.45 * nb;
    const a = base * (0.82 + 0.18 * Math.sin(t * 2.1)), b = base * (0.82 + 0.18 * Math.sin(t * 2.1 + Math.PI));
    bulbA.color.setScalar(a); bulbAc.color.setScalar(a);
    bulbB.color.setScalar(b); bulbBc.color.setScalar(b);
    starMat.emissiveIntensity = 0.35 + 1.6 * nb * (0.92 + 0.08 * Math.sin(t * 1.3));
    if (starGlow) starGlow.opacity = 0.25 + 0.65 * nb;
    // звёзды на фасаде: каждая плавно переливается своим цветом, в своём темпе
    const c = new THREE.Color(), lum = 0.45 + 0.25 * nb;
    for (const { im, part } of stars) {
      part.forEach((p, k) => im.setColorAt(k, c.setHSL((p.ph + t * p.sp) % 1, 0.85, lum * (0.8 + 0.2 * Math.sin(t * 0.9 + p.ph * 6)))));
      im.instanceColor.needsUpdate = true;
    }
    if (light) light.intensity = 55 * nb;
  }
  return { setOn, update, isOn: () => on, giftHits: () => (on ? giftMeshes : []) };
}

/**
 * Новый год внутри офиса, легко и без перегруза: ёлочка в центре свободной зоны (игрушки, бусы, огоньки, звезда,
 * подарки на красной юбке), гирлянда над стеной команды, венок у лифта. Координаты — внутри этажа (группа этажа).
 * tree — центр ёлки; teamWall — { x1, x2, z } стена команды; lift — { x, z } край дверей лифта (двери смотрят на +x).
 * Возвращает group, rects (столкновения: ствол и подарки) и update(night, t) — огоньки мигают.
 */
export function makeOfficeNewYear({ tree, teamWall, lift }) {
  const K = makeKit(null);
  const { keep, bulbA, bulbB, firMat, starMat, bulbs, balls, gifts, rnd, pick, giftPile } = K;
  const g = new THREE.Group();
  const H = 3.4, { x, z } = tree;
  const fir = new THREE.Mesh(keep(firGeo(FIR, { seg: 9, paws: true, trunkR: 0.03 })), firMat);
  fir.scale.setScalar(H); fir.position.set(x, 0.03, z); fir.castShadow = true; g.add(fir);
  // юбка под ёлкой: красный бархат с белой каймой
  const skirt = new THREE.Mesh(keep(new THREE.CylinderGeometry(1.85, 1.9, 0.05, 36)), keep(mat(0x9f1239, { roughness: 0.9 })));
  skirt.position.set(x, 0.045, z); skirt.receiveShadow = true; g.add(skirt);
  const trim = new THREE.Mesh(keep(new THREE.TorusGeometry(1.87, 0.06, 6, 40)), keep(mat(0xf8fafc, { roughness: 1 })));
  trim.rotation.x = Math.PI / 2; trim.position.set(x, 0.07, z); g.add(trim);
  const orn = [];
  for (let q = 0; q < 42; q++) { const p = onFir(FIR, rnd, 1.0); orn.push({ x: x + p.x * H, y: p.y * H, z: z + p.z * H, r: 0.07 + rnd() * 0.05, c: pick(BALLS) }); }
  for (let k = 0; k < 90; k++) {
    const t = k / 90, y = 0.2 + t * 0.7, r = firRadius(FIR, y);
    if (r > 0.01) { const a = -t * Math.PI * 2 * 4 + 1; orn.push({ x: x + Math.cos(a) * r * H, y: y * H - 0.05, z: z + Math.sin(a) * r * H, r: 0.03, c: 0xf6c453 }); }
  }
  balls(g, orn);
  const lights = [];
  for (let k = 0; k < 120; k++) {
    const t = k / 120, y = 0.18 + t * 0.74, r = firRadius(FIR, y) * 1.04;
    if (r > 0.01) { const a = t * Math.PI * 2 * 5; lights.push({ x: x + Math.cos(a) * r * H, y: y * H, z: z + Math.sin(a) * r * H, r: 0.035, c: k % 6 === 2 ? 0xff6b6b : WARM }); }
  }
  bulbs(g, lights, false);
  const shape = new THREE.Shape();
  for (let k = 0; k < 10; k++) { const a = Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 0.1 : 0.26; if (k) shape.lineTo(Math.cos(a) * r, Math.sin(a) * r); else shape.moveTo(Math.cos(a) * r, Math.sin(a) * r); }
  const starGeo = keep(new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: true, bevelThickness: 0.02, bevelSize: 0.02, bevelSegments: 1 }));
  starGeo.translate(0, 0, -0.025);
  for (const ry of [0, Math.PI / 2]) { const s = new THREE.Mesh(starGeo, starMat); s.position.set(x, H + 0.18, z); s.rotation.y = ry; g.add(s); }
  // подарки вокруг, за краем веток
  const list = giftPile(x, z, 7, 1.35, 1.7, 0.42, 0.7);
  gifts(g, list);
  const rects = [{ x, z, w: 0.6, d: 0.6 }, ...list.map((p) => ({ x: p.x, z: p.z, w: p.w * 0.9, d: p.w * 0.9 }))];
  // гирлянда над стеной команды, со стороны лифта: провисает между креплениями
  if (teamWall) {
    const tw = teamWall, len = tw.x2 - tw.x1, cnt = Math.max(8, Math.round(len / 0.35)), line = [];
    for (let k = 0; k <= cnt; k++) { const t = k / cnt, f = ((t * len) / 2.4) % 1; line.push({ x: tw.x1 + 0.2 + (len - 0.4) * t, y: 3.0 - 0.22 * Math.sin(Math.PI * f), z: tw.z - 0.2, r: 0.04, c: k % 5 === 2 ? 0xff6b6b : WARM }); }
    bulbs(g, line, false);
  }
  // венок рядом с дверями лифта
  if (lift) {
    const wz = lift.z - 1.75, wy = 1.95, wx = lift.x + 0.1;
    const ring = new THREE.Mesh(keep(new THREE.TorusGeometry(0.36, 0.12, 7, 18)), keep(new THREE.MeshStandardMaterial({ color: 0x14532d, roughness: 0.9, flatShading: true })));
    ring.rotation.y = Math.PI / 2; ring.position.set(wx, wy, wz); g.add(ring);
    const bow = keep(new THREE.MeshStandardMaterial({ color: 0xb91c1c, roughness: 0.5 }));
    const box = keep(new THREE.BoxGeometry(1, 1, 1));
    for (const s of [-1, 1]) { const b = new THREE.Mesh(box, bow); b.scale.set(0.05, 0.13, 0.2); b.position.set(wx + 0.1, wy - 0.42, wz + s * 0.11); b.rotation.x = s * 0.45; g.add(b); }
    const wl = [];
    for (let k = 0; k < 9; k++) { const a = (k / 9) * Math.PI * 2; wl.push({ x: wx + 0.11, y: wy + Math.sin(a) * 0.36, z: wz + Math.cos(a) * 0.36, r: 0.028 }); }
    bulbs(g, wl, false);
  }
  function update(night, t) {
    const nb = Math.max(0, Math.min(1, (night - 0.35) / 0.4));
    const base = 0.75 + 0.25 * nb;
    bulbA.color.setScalar(base * (0.82 + 0.18 * Math.sin(t * 2.1)));
    bulbB.color.setScalar(base * (0.82 + 0.18 * Math.sin(t * 2.1 + Math.PI)));
    starMat.emissiveIntensity = 0.5 + 0.8 * nb;
  }
  return { group: g, rects, update, giftMeshes: K.giftMeshes };
}
