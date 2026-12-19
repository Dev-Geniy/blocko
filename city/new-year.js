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
const BIG = [[0.4, 0.26, 0.1], [0.35, 0.25, 0.27], [0.3, 0.24, 0.43], [0.24, 0.23, 0.58], [0.17, 0.21, 0.72], [0.1, 0.19, 0.84]];
function firGeo(tiers, { seg = 7, trunk = true } = {}) {
  const parts = tiers.map(([r, h, y0], k) => {
    const geo = new THREE.ConeGeometry(r, h, seg, 2, true);
    geo.rotateY(k * 0.45); geo.translate(0, y0 + h / 2, 0);
    const green = k % 2 ? PINE2 : PINE;
    return { geo, color: (y) => (y > y0 + h * 0.62 ? SNOW : green) };
  });
  if (trunk) {
    const geo = new THREE.CylinderGeometry(0.035, 0.05, tiers[0][2] + 0.04, 6, 1, true); geo.translate(0, (tiers[0][2] + 0.04) / 2, 0);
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
  const geos = [], mats = [];
  const keep = (x) => { if (x.isBufferGeometry) geos.push(x); else mats.push(x); return x; };

  // огоньки: две группы мигают в противофазе; общие материалы для двора и здания (у здания — со срезом)
  const bulbGeo = keep(new THREE.SphereGeometry(1, 6, 4));
  const bulbA = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  const bulbB = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false }));
  const bulbAc = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, clippingPlanes: [tower.plane] }));
  const bulbBc = keep(new THREE.MeshBasicMaterial({ color: 0xffffff, toneMapped: false, clippingPlanes: [tower.plane] }));
  const ballGeo = keep(new THREE.SphereGeometry(1, 12, 8));
  const ballMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, metalness: 0.55, roughness: 0.22 }));
  const firMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.92, flatShading: true }));
  const boxGeo = keep(new THREE.BoxGeometry(1, 1, 1)); boxGeo.translate(0, 0.5, 0);
  const giftMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.55 }));
  const ribbonMat = keep(new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.3, metalness: 0.35 }));
  const starMat = keep(new THREE.MeshStandardMaterial({ color: 0xfacc15, emissive: 0xffc94a, emissiveIntensity: 0.5, metalness: 0.6, roughness: 0.25 }));
  let light = null;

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
  /** Подарки: коробка, две ленты крест-накрест и бантик сверху */
  function gifts(parent, list) {
    if (!list.length) return;
    const boxes = new THREE.InstancedMesh(boxGeo, giftMat, list.length);
    const rib = new THREE.InstancedMesh(boxGeo, ribbonMat, list.length * 3);
    const o = new THREE.Object3D(), c = new THREE.Color();
    list.forEach((g, k) => {
      o.position.set(g.x, 0.03, g.z); o.rotation.set(0, g.rot, 0); o.scale.set(g.w, g.h, g.d); o.updateMatrix();
      boxes.setMatrixAt(k, o.matrix); boxes.setColorAt(k, c.set(g.c));
      const e = 0.012;
      o.scale.set(g.w + e, g.h + e, g.d * 0.16); o.updateMatrix(); rib.setMatrixAt(k * 3, o.matrix);
      o.scale.set(g.w * 0.16, g.h + e, g.d + e); o.updateMatrix(); rib.setMatrixAt(k * 3 + 1, o.matrix);
      // бантик — маленький кубик, повёрнутый на 45°
      const bow = Math.min(g.w, g.d) * 0.28;
      o.position.set(g.x, 0.03 + g.h, g.z); o.rotation.set(Math.PI / 4, g.rot, Math.PI / 4); o.scale.setScalar(bow); o.updateMatrix(); rib.setMatrixAt(k * 3 + 2, o.matrix);
      for (let q = 0; q < 3; q++) rib.setColorAt(k * 3 + q, c.set(g.rc));
    });
    boxes.castShadow = true; boxes.receiveShadow = true; rib.castShadow = true;
    parent.add(boxes, rib);
    giftMeshes.push(boxes, rib); // по ним можно нажать: откроется новогодний подарок
  }
  let seed = 2026;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const pick = (a) => a[Math.floor(rnd() * a.length)];
  const giftPile = (x, z, n, spread) => {
    const out = [];
    const COLS = [[0xdc2626, 0xfde68a], [0x1d4ed8, 0xf8fafc], [0xf8fafc, 0xdc2626], [0x15803d, 0xfacc15], [0xfacc15, 0xb91c1c], [0x7c3aed, 0xf8fafc]];
    for (let k = 0; k < n; k++) {
      const a = (k / n) * Math.PI * 2 + rnd() * 0.5, r = spread * (0.35 + rnd() * 0.65);
      const w = 0.45 + rnd() * 0.5, [c, rc] = pick(COLS);
      out.push({ x: x + Math.cos(a) * r, z: z + Math.sin(a) * r, w, d: w * (0.7 + rnd() * 0.5), h: 0.3 + rnd() * 0.45, rot: rnd() * Math.PI, c, rc });
    }
    return out;
  };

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
    const H = 12.5;
    const big = new THREE.Mesh(keep(firGeo(BIG, { seg: 10 })), firMat);
    big.scale.setScalar(H); big.position.set(bx, 0.03, bz); big.castShadow = true; big.receiveShadow = true; yard.add(big);
    // снежный круг под ёлкой
    const skirt = new THREE.Mesh(keep(new THREE.CylinderGeometry(5.2, 5.4, 0.12, 32)), keep(mat(0xf1f5f9, { roughness: 1 })));
    skirt.position.set(bx, 0.06, bz); skirt.receiveShadow = true; yard.add(skirt);
    // игрушки: крупные шары по всем ярусам
    const orn = [];
    for (let q = 0; q < 78; q++) { const p = onFir(BIG, rnd); orn.push({ x: bx + p.x * H, y: p.y * H, z: bz + p.z * H, r: 0.2 + rnd() * 0.13, c: pick(BALLS) }); }
    balls(yard, orn);
    // гирлянда спиралью: шесть витков снизу вверх, тёплые огоньки и немного цветных
    const lights = [];
    const N = 220;
    for (let k = 0; k < N; k++) {
      const t = k / N, y = 0.14 + t * 0.78;
      const r = firRadius(BIG, y) * 1.03;
      if (r <= 0.01) continue;
      const a = t * Math.PI * 2 * 6;
      lights.push({ x: bx + Math.cos(a) * r * H, y: y * H, z: bz + Math.sin(a) * r * H, r: 0.075, c: k % 7 === 3 ? 0xff6b6b : k % 7 === 5 ? 0x9ad1ff : WARM });
    }
    bulbs(yard, lights, false);
    // звезда на макушке: две скрещённые, видна со всех сторон
    const shape = new THREE.Shape();
    for (let k = 0; k < 10; k++) { const a = Math.PI / 2 + (k * Math.PI) / 5, r = k % 2 ? 0.3 : 0.72; const px = Math.cos(a) * r, py = Math.sin(a) * r; if (k) shape.lineTo(px, py); else shape.moveTo(px, py); }
    const starGeo = keep(new THREE.ExtrudeGeometry(shape, { depth: 0.12, bevelEnabled: true, bevelThickness: 0.05, bevelSize: 0.05, bevelSegments: 1 }));
    starGeo.translate(0, 0, -0.06);
    for (const ry of [0, Math.PI / 2]) { const s = new THREE.Mesh(starGeo, starMat); s.position.set(bx, H + 0.55, bz); s.rotation.y = ry; yard.add(s); }
    // подарки под ёлкой
    let list = giftPile(bx, bz, 14, 3.9);
    // у входа — горка подарков слева, снеговик справа; маленькие ёлки по бокам двери
    const gx = -(DOOR_W / 2 + 4.2), gz = front + 5.2;
    list = list.concat(giftPile(gx, gz, 5, 0.9));
    const s1x = DOOR_W / 2 + 5.4, s1z = front + 5.6;
    yard.add(snowman(s1x, s1z, -0.5));
    // дальше по двору, по другую сторону дорожки от ёлки, — второй снеговик с подарками
    const side = bx > 0 ? -1 : 1;
    const [s2x, s2z] = spot([[side * 11, front + 15], [side * 9, front + 12], [side * 16, front + 11], [side * 8, front + 19]].map(([x, z]) => [x, Math.min(z, plaza - 4)]), 2.4);
    yard.add(snowman(s2x, s2z, -0.9));
    list = list.concat(giftPile(s2x - 1.6, s2z + 1.1, 4, 0.7));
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
    // столкновения: ёлка с подарками, снеговики, горки подарков
    rect(bx, bz, 6.4, 6.4); rect(gx, gz, 1.9, 1.9); rect(s1x, s1z, 1.3, 1.3); rect(s2x, s2z, 1.3, 1.3); rect(s2x - 1.6, s2z + 1.1, 1.5, 1.5);
    // тёплый свет от ёлки вечером — один на весь двор, без теней
    light = new THREE.PointLight(0xffc98a, 0, 24, 2); light.position.set(bx, 4.5, bz + 3); yard.add(light);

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
    building.visible = on;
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
    if (light) light.intensity = 55 * nb;
  }
  return { setOn, update, isOn: () => on, giftHits: () => (on ? giftMeshes : []) };
}
