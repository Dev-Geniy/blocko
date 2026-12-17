// Мир Blocko Office: площадь перед бизнес-центром, сам бизнес-центр и неподвижная панорама города вокруг.
// Панорама — вид из окон: река с мостами, парки, деловой центр со стеклянными башнями, телебашня, горы в дымке.
// Без машин, жителей и анимации, всего несколько моделей на весь город.
// Только картинка и геометрия (стены для столкновений). Логика офиса — в office-app.js.
import { THREE, mat, labelSprite, surfaceTex } from './city-kit.js';
import { buildTower } from './city-tower.js';

export { THREE, labelSprite };

const PLAZA = 46; // половина стороны площади: дальше — живая изгородь
const ROAD_IN = 58, ROAD_W = 10; // кольцевая дорога вокруг площади (просто картинка)

/** Окна дома на холсте: днём — стекло в рамах, ночью часть окон светится (emissive) */
function windowTextures(seed) {
  const W = 64, H = 128, cols = 4, rows = 8;
  const day = document.createElement('canvas'); day.width = W; day.height = H;
  const night = document.createElement('canvas'); night.width = W; night.height = H;
  const d = day.getContext('2d'), n = night.getContext('2d');
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  d.fillStyle = '#e7e5e4'; d.fillRect(0, 0, W, H);
  n.fillStyle = '#000000'; n.fillRect(0, 0, W, H);
  const cw = W / cols, ch = H / rows;
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    const x = c * cw + 2, y = r * ch + 3, w = cw - 4, h = ch - 6;
    d.fillStyle = rnd() < 0.5 ? '#94a3b8' : '#a5b4c8';
    d.fillRect(x, y, w, h);
    if (rnd() < 0.42) { n.fillStyle = rnd() < 0.7 ? '#fde68a' : '#fef3c7'; n.fillRect(x, y, w, h); }
  }
  const tex = (c) => {
    const t = new THREE.CanvasTexture(c);
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 2;
    return t;
  };
  return { day: tex(day), night: tex(night) };
}

/** Стеклянный фасад небоскрёба: днём — голубое стекло с отражением неба и рамами, ночью — светятся офисы */
function glassTextures(seed, hue) {
  const W = 128, H = 256, cols = 8, rows = 16;
  const day = document.createElement('canvas'); day.width = W; day.height = H;
  const night = document.createElement('canvas'); night.width = W; night.height = H;
  const d = day.getContext('2d'), n = night.getContext('2d');
  let s = seed;
  const rnd = () => { s = (s * 16807) % 2147483647; return (s - 1) / 2147483646; };
  const gr = d.createLinearGradient(0, 0, W, H);
  gr.addColorStop(0, hue[0]); gr.addColorStop(0.55, hue[1]); gr.addColorStop(1, hue[2]);
  d.fillStyle = gr; d.fillRect(0, 0, W, H);
  // блики отражённого неба
  d.fillStyle = 'rgba(255,255,255,0.18)'; d.beginPath(); d.moveTo(0, H * 0.2); d.lineTo(W, 0); d.lineTo(W, H * 0.12); d.lineTo(0, H * 0.34); d.fill();
  n.fillStyle = '#000000'; n.fillRect(0, 0, W, H);
  const cw = W / cols, ch = H / rows;
  d.fillStyle = 'rgba(15,23,42,0.45)';
  for (let r = 0; r <= rows; r++) d.fillRect(0, r * ch - 1, W, 2);
  for (let c = 0; c <= cols; c++) d.fillRect(c * cw - 0.5, 0, 1, H);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    if (rnd() < 0.38) { n.fillStyle = rnd() < 0.75 ? '#fde68a' : '#bae6fd'; n.fillRect(c * cw + 1, r * ch + 2, cw - 2, ch - 4); }
  }
  const tex = (c) => { const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4; return t; };
  return { day: tex(day), night: tex(night) };
}

/** Земля города: кварталы, тротуары и улицы (повторяется плиткой) */
function cityGroundTex() {
  const c = document.createElement('canvas'); c.width = 256; c.height = 256;
  const x = c.getContext('2d');
  x.fillStyle = '#6b7280'; x.fillRect(0, 0, 256, 256); // улицы
  x.fillStyle = '#a8a29e'; x.fillRect(18, 18, 220, 220); // тротуар
  x.fillStyle = '#9ca3af'; x.fillRect(26, 26, 204, 204); // квартал
  x.fillStyle = '#86a874'; x.fillRect(40, 40, 70, 60); x.fillRect(150, 140, 64, 70); // дворы с зеленью
  x.strokeStyle = '#f5f5f4'; x.lineWidth = 2; x.setLineDash([10, 10]);
  x.beginPath(); x.moveTo(0, 9); x.lineTo(256, 9); x.moveTo(9, 0); x.lineTo(9, 256); x.stroke();
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

/**
 * Вид из окон: город, которым хочется любоваться. Всё неподвижно и собрано в несколько моделей на весь город.
 *  - ближнее кольцо: набережная, река с двумя мостами, парки с деревьями, невысокие дома;
 *  - дальше — деловой центр: стеклянные башни (прямые, круглые, ступенчатые) со шпилями и красными огнями;
 *  - телебашня — ориентир на горизонте, за городом — горы в дымке.
 * Окна домов и башен светятся вечером: материалы попадают в windows, как окна бизнес-центра.
 */
function buildPanorama(scene, windows) {
  let seed = 9173;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const o = new THREE.Object3D();
  const col = new THREE.Color();

  // ---------- река: сектор кольца на юго-востоке, вдоль неё набережная; два моста ----------
  const RIVER = { r1: 88, r2: 106, a1: -0.35, a2: 2.15 };
  const inRiver = (x, z, m = 0) => {
    const r = Math.hypot(x, z); let a = Math.atan2(z, x);
    return r > RIVER.r1 - m && r < RIVER.r2 + m && a > RIVER.a1 - 0.05 && a < RIVER.a2 + 0.05;
  };
  {
    const embank = new THREE.Mesh(new THREE.RingGeometry(RIVER.r1 - 4, RIVER.r2 + 4, 96, 1, -RIVER.a2, RIVER.a2 - RIVER.a1), mat(0xd6d3d1, { roughness: 0.9 }));
    embank.rotation.x = -Math.PI / 2; embank.position.y = 0.04; scene.add(embank);
    const water = new THREE.Mesh(new THREE.RingGeometry(RIVER.r1, RIVER.r2, 96, 1, -RIVER.a2, RIVER.a2 - RIVER.a1),
      new THREE.MeshStandardMaterial({ color: 0x2563eb, roughness: 0.12, metalness: 0.55, emissive: 0x0c4a6e, emissiveIntensity: 0.15 }));
    water.rotation.x = -Math.PI / 2; water.position.y = 0.06; scene.add(water);
    const bridgeM = mat(0xe7e5e4, { roughness: 0.7 }), cableM = mat(0xf8fafc, { roughness: 0.4, metalness: 0.4 });
    for (const a of [0.35, 1.45]) {
      const rm = (RIVER.r1 + RIVER.r2) / 2, len = RIVER.r2 - RIVER.r1 + 12;
      const g = new THREE.Group();
      const deck = new THREE.Mesh(new THREE.BoxGeometry(len, 0.8, 9), bridgeM); deck.position.y = 1.6; g.add(deck);
      for (const px of [-len / 4, len / 4]) {
        const pyl = new THREE.Mesh(new THREE.BoxGeometry(1.2, 16, 1.2), cableM); pyl.position.set(px, 8, 0); g.add(pyl);
        for (const sx of [-1, 1]) for (const sz of [-4, 4]) {
          const cab = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.08, 15, 4), cableM);
          cab.position.set(px + sx * 5, 8.6, sz); cab.rotation.z = sx * 0.73; g.add(cab);
        }
      }
      g.position.set(Math.cos(a) * rm, 0, Math.sin(a) * rm);
      g.rotation.y = -a;
      scene.add(g);
    }
  }

  // ---------- парки: зелёные круги с деревьями ----------
  const PARKS = [];
  for (const [a, r, rad] of [[-1.2, 118, 16], [-2.4, 104, 14], [2.8, 122, 18], [-0.6, 150, 15], [1.0, 128, 12], [3.6, 98, 12]]) PARKS.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, rad });
  const inPark = (x, z, m = 0) => PARKS.some((p) => Math.hypot(x - p.x, z - p.z) < p.rad + m);
  {
    const grass = mat(0x5fae5a, { roughness: 1 });
    const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 3, 6); trunkGeo.translate(0, 1.5, 0);
    const crownGeo = new THREE.IcosahedronGeometry(2.4, 0); crownGeo.translate(0, 4.6, 0);
    const spots = [];
    for (const p of PARKS) {
      const disc = new THREE.Mesh(new THREE.CircleGeometry(p.rad, 32), grass);
      disc.rotation.x = -Math.PI / 2; disc.position.set(p.x, 0.05, p.z); scene.add(disc);
      for (let k = 0; k < Math.round(p.rad * 1.4); k++) { const a = rnd() * Math.PI * 2, r = Math.sqrt(rnd()) * (p.rad - 2); spots.push({ x: p.x + Math.cos(a) * r, z: p.z + Math.sin(a) * r, s: 0.8 + rnd() * 0.7 }); }
    }
    // деревья вдоль набережной
    for (let a = RIVER.a1 + 0.05; a < RIVER.a2; a += 0.045) for (const r of [RIVER.r1 - 2.5, RIVER.r2 + 2.5]) spots.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, s: 0.7 + rnd() * 0.3 });
    const trunks = new THREE.InstancedMesh(trunkGeo, mat(0x7c5a3c), spots.length);
    const crowns = new THREE.InstancedMesh(crownGeo, mat(0xffffff, { roughness: 0.95 }), spots.length);
    spots.forEach((t, k) => {
      o.position.set(t.x, 0, t.z); o.rotation.set(0, rnd() * 6, 0); o.scale.setScalar(t.s); o.updateMatrix();
      trunks.setMatrixAt(k, o.matrix); crowns.setMatrixAt(k, o.matrix);
      crowns.setColorAt(k, col.setHSL(0.27 + rnd() * 0.08, 0.5, 0.33 + rnd() * 0.12));
    });
    for (const m of [trunks, crowns]) { m.matrixAutoUpdate = false; scene.add(m); }
  }

  // ---------- дома: ближе — ниже, дальше — выше; деловой центр — стеклянные башни ----------
  const boxGeo = new THREE.BoxGeometry(1, 1, 1); boxGeo.translate(0, 0.5, 0);
  const cylGeo = new THREE.CylinderGeometry(0.5, 0.5, 1, 24); cylGeo.translate(0, 0.5, 0);
  const roofMat = mat(0x52525b, { roughness: 0.9 });
  const kinds = {
    stone: { geo: boxGeo, list: [], rep: [2, 3], tex: windowTextures(31), glass: false },
    glassA: { geo: boxGeo, list: [], rep: [1, 3], tex: glassTextures(57, ['#93c5fd', '#3b82f6', '#1e3a8a']), glass: true },
    glassB: { geo: boxGeo, list: [], rep: [1, 3], tex: glassTextures(77, ['#a5f3fc', '#0e7490', '#164e63']), glass: true },
    round: { geo: cylGeo, list: [], rep: [3, 3], tex: glassTextures(91, ['#e0e7ff', '#6366f1', '#312e81']), glass: true },
  };
  const spires = [];
  const tints = [0xf5f5f4, 0xe2e8f0, 0xfef3c7, 0xe7e5e4, 0xfde2cf, 0xd1fae5];
  const put = (kind, x, z, w, d, h, y, a, tint) => kinds[kind].list.push({ x, z, w, d, h, y, a, tint });
  for (const [r0, r1, count, low, high] of [[84, 140, 34, 8, 20], [150, 240, 42, 26, 64], [250, 380, 60, 50, 130]]) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.06;
      const r = r0 + rnd() * (r1 - r0);
      const x = Math.cos(a) * r, z = Math.sin(a) * r;
      if (inRiver(x, z, 12) || inPark(x, z, 10)) continue;
      const w = 12 + rnd() * 12, d = 12 + rnd() * 12;
      const h = low + rnd() * (high - low);
      const far = r > 140;
      const pick = rnd();
      if (!far || pick < 0.3) { put('stone', x, z, w, d, h, 0, a, tints[Math.floor(rnd() * tints.length)]); continue; }
      if (pick < 0.5) { const dd = Math.min(w, d); put('round', x, z, dd, dd, h, 0, a, 0xffffff); if (h > 70) spires.push({ x, z, y: h, s: 1 }); continue; }
      const kind = rnd() < 0.5 ? 'glassA' : 'glassB';
      if (pick < 0.75 || h < 60) { put(kind, x, z, w, d, h, 0, a, 0xffffff); if (h > 80) spires.push({ x, z, y: h, s: 1 }); continue; }
      // ступенчатая башня: широкое основание, выше уже, на вершине шпиль
      const h1 = h * 0.55, h2 = h * 0.3, h3 = h * 0.15;
      put(kind, x, z, w, d, h1, 0, a, 0xffffff);
      put(kind, x, z, w * 0.72, d * 0.72, h2, h1, a, 0xffffff);
      put(kind, x, z, w * 0.45, d * 0.45, h3, h1 + h2, a, 0xffffff);
      spires.push({ x, z, y: h, s: 1.4 });
    }
  }
  for (const k of Object.values(kinds)) {
    if (!k.list.length) continue;
    const geo = k.geo.clone();
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * k.rep[0], uv.getY(i) * k.rep[1]);
    const wallMat = new THREE.MeshStandardMaterial({
      map: k.tex.day, emissive: 0xffe7a8, emissiveMap: k.tex.night, emissiveIntensity: 0,
      roughness: k.glass ? 0.18 : 0.75, metalness: k.glass ? 0.6 : 0.05, envMapIntensity: k.glass ? 1.4 : 1,
    });
    const mats = k.geo === boxGeo ? [wallMat, wallMat, roofMat, roofMat, wallMat, wallMat] : [wallMat, roofMat, roofMat];
    const im = new THREE.InstancedMesh(geo, mats, k.list.length);
    k.list.forEach((b, n) => {
      o.position.set(b.x, b.y, b.z); o.rotation.set(0, -b.a, 0); o.scale.set(b.w, b.h, b.d); o.updateMatrix();
      im.setMatrixAt(n, o.matrix); im.setColorAt(n, col.set(b.tint));
    });
    im.matrixAutoUpdate = false;
    scene.add(im);
    windows.push({ material: wallMat });
  }
  // шпили и красные огни на вершинах
  if (spires.length) {
    const spGeo = new THREE.ConeGeometry(0.5, 14, 6); spGeo.translate(0, 7, 0);
    const spM = new THREE.InstancedMesh(spGeo, mat(0xe5e7eb, { metalness: 0.8, roughness: 0.25 }), spires.length);
    const redGeo = new THREE.SphereGeometry(0.7, 8, 6);
    const red = new THREE.InstancedMesh(redGeo, new THREE.MeshBasicMaterial({ color: 0xef4444 }), spires.length);
    spires.forEach((p, k) => {
      o.position.set(p.x, p.y, p.z); o.rotation.set(0, 0, 0); o.scale.setScalar(p.s); o.updateMatrix(); spM.setMatrixAt(k, o.matrix);
      o.position.y = p.y + 14 * p.s; o.updateMatrix(); red.setMatrixAt(k, o.matrix);
    });
    scene.add(spM, red);
  }

  // ---------- телебашня: ориентир на горизонте ----------
  {
    const g = new THREE.Group();
    const cm = mat(0xf1f5f9, { roughness: 0.5 });
    const shaft = new THREE.Mesh(new THREE.CylinderGeometry(2.2, 5.5, 150, 16), cm); shaft.position.y = 75; g.add(shaft);
    const pod = new THREE.Mesh(new THREE.SphereGeometry(9, 24, 16), mat(0x60a5fa, { metalness: 0.6, roughness: 0.2 })); pod.position.y = 118; pod.scale.y = 0.7; g.add(pod);
    const deck = new THREE.Mesh(new THREE.TorusGeometry(10, 1, 8, 32), cm); deck.rotation.x = Math.PI / 2; deck.position.y = 112; g.add(deck);
    const glowM = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0x7dd3fc, emissiveIntensity: 0 });
    const ring = new THREE.Mesh(new THREE.TorusGeometry(9.2, 0.35, 6, 40), glowM); ring.rotation.x = Math.PI / 2; ring.position.y = 118; g.add(ring);
    windows.push({ material: glowM });
    const ant = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 1.2, 46, 8), mat(0xe11d48)); ant.position.y = 150 + 23; g.add(ant);
    const top = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xef4444 })); top.position.y = 197; g.add(top);
    const a = -2.15, r = 260;
    g.position.set(Math.cos(a) * r, 0, Math.sin(a) * r);
    scene.add(g);
  }

  // ---------- горы на горизонте, в дымке ----------
  {
    const hills = [];
    for (let i = 0; i < 46; i++) {
      const a = (i / 46) * Math.PI * 2 + rnd() * 0.1, r = 470 + rnd() * 60;
      hills.push({ x: Math.cos(a) * r, z: Math.sin(a) * r, h: 50 + rnd() * 90, w: 70 + rnd() * 60 });
    }
    const geo = new THREE.ConeGeometry(1, 1, 7); geo.translate(0, 0.5, 0);
    const im = new THREE.InstancedMesh(geo, mat(0x9db4c8, { roughness: 1, flatShading: true }), hills.length);
    hills.forEach((h, k) => { o.position.set(h.x, -2, h.z); o.rotation.set(0, rnd() * 3, 0); o.scale.set(h.w, h.h, h.w); o.updateMatrix(); im.setMatrixAt(k, o.matrix); });
    scene.add(im);
  }
}

/** Простое дерево у площади */
function tree(scene, x, z, s) {
  const g = new THREE.Group();
  const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.18 * s, 0.24 * s, 2.2 * s, 8), mat(0x8b5e3c));
  trunk.position.y = 1.1 * s; trunk.castShadow = true; g.add(trunk);
  const crown = new THREE.Mesh(new THREE.IcosahedronGeometry(1.5 * s, 1), mat(0x4ade80, { roughness: 0.9 }));
  crown.position.y = 3.0 * s; crown.castShadow = true; g.add(crown);
  g.position.set(x, 0, z);
  scene.add(g);
}

/**
 * Строит мир офиса. Возвращает { walls, windows, tower, plaza }:
 * walls — прямоугольники, сквозь которые нельзя пройти; windows — что светится вечером; tower — бизнес-центр.
 */
export function buildOfficeWorld(scene) {
  const walls = [];
  const windows = [];
  const wall = (x, z, w, d) => walls.push({ x1: x - w / 2, z1: z - d / 2, x2: x + w / 2, z2: z + d / 2 });

  // земля города, кольцо дороги, площадь с плиткой, газоны
  const gTex = cityGroundTex(); gTex.repeat.set(60, 60);
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({ color: 0xffffff, map: gTex, roughness: 1 }));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  scene.add(ground);
  const flat = (w, d, m, x, z, y) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(w, d), m); p.rotation.x = -Math.PI / 2; p.position.set(x, y, z); p.receiveShadow = true; scene.add(p); return p; };
  const road = new THREE.Mesh(new THREE.RingGeometry(ROAD_IN, ROAD_IN + ROAD_W, 64), new THREE.MeshStandardMaterial({ color: 0xffffff, map: surfaceTex('asphalt', 12), roughness: 0.92 }));
  road.rotation.x = -Math.PI / 2; road.position.y = 0.02; road.receiveShadow = true; scene.add(road);
  // газон между площадью и дорогой (площадь лежит поверх)
  const lawn = new THREE.Mesh(new THREE.CircleGeometry(ROAD_IN, 64), new THREE.MeshStandardMaterial({ color: 0xffffff, map: surfaceTex('grass', 10), roughness: 1 }));
  lawn.rotation.x = -Math.PI / 2; lawn.position.y = 0.015; lawn.receiveShadow = true; scene.add(lawn);
  flat(PLAZA * 2 + 2.4, PLAZA * 2 + 2.4, new THREE.MeshStandardMaterial({ color: 0xffffff, map: surfaceTex('tiles', 24), roughness: 0.95 }), 0, 0, 0.03);

  // живая изгородь по краю площади: дальше не уйти
  const hedge = mat(0x3f8f4f, { roughness: 1 });
  for (const [w, d, x, z] of [[PLAZA * 2 + 2, 1.2, 0, -PLAZA], [PLAZA * 2 + 2, 1.2, 0, PLAZA], [1.2, PLAZA * 2, -PLAZA, 0], [1.2, PLAZA * 2, PLAZA, 0]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), hedge);
    m.position.set(x, 0.55, z); m.castShadow = true; m.receiveShadow = true; scene.add(m);
    wall(x, z, w, d);
  }
  // деревья по площади (не перед входом)
  for (const [x, z, s] of [[-30, 30, 1.1], [-38, 10, 1], [-34, -22, 1.2], [30, 32, 1], [38, 8, 1.15], [34, -26, 1], [-14, 36, 0.9], [16, 38, 0.95], [0, -38, 1.1], [-24, -38, 0.9], [24, -38, 1]]) {
    tree(scene, x, z, s);
    wall(x, z, 0.8 * s, 0.8 * s);
  }

  buildPanorama(scene, windows);

  // Бизнес-центр «Blocko Office» в центре площади
  // Здание растёт вместе с командой (этап 8): перестройка в том же объекте tower, ссылки на него остаются верными
  const tower = {};
  let floors = [{ name: 'Офис', taken: true }]; // до загрузки проектов: один этаж
  function place(W, D) {
    if (tower.dispose) tower.dispose();
    const t = buildTower(scene, { x: 0, z: 0, walls, windows, W, D });
    const setFloors = (list) => { floors = list; t.setFloors(list); };
    Object.assign(tower, t, { setFloors });
    t.setFloors(floors);
  }
  place();
  /** Размер здания под команду; true — здание перестроено */
  function resizeTower(W, D) {
    if (W === tower.W && D === tower.D) return false;
    place(W, D);
    return true;
  }

  return { walls, windows, tower, plaza: PLAZA, resizeTower };
}
