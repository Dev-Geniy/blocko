// Мир Blocko Office: площадь перед бизнес-центром, сам бизнес-центр и неподвижная панорама города вокруг.
// Панорама — вид из окон: река с мостами, парки, деловой центр со стеклянными башнями, телебашня, горы в дымке.
// Без машин, жителей и анимации, всего несколько моделей на весь город.
// Только картинка и геометрия (стены для столкновений). Логика офиса — в office-app.js.
import { THREE, mat, labelSprite, surfaceTex } from './city-kit.js';
import { buildTower } from './city-tower.js';
import { makeNewYear } from './new-year.js';

export { THREE, labelSprite };

const PLAZA = 46; // половина стороны площади: дальше — живая изгородь
// Город — сетка кварталов: улицы под прямым углом, площадь с бизнес-центром — центральный квартал.
const PITCH = 114; // шаг сетки: от середины улицы до середины следующей
const STREET = 12; // ширина улицы
const EDGE = PITCH / 2; // середина первой улицы вокруг площади
const CELLS = 8; // кварталов на север и юг от площади
const WEST = -2, EAST = 4; // на запад город переходит в пустыню, на восток — в набережную и море
const CITY_X1 = EDGE + (WEST - 1) * PITCH - STREET / 2, CITY_X2 = EDGE + EAST * PITCH + STREET / 2; // край асфальта
// река вместо улицы к югу: прямое русло с набережными и мостами на перекрёстках
const RIVER = { z: EDGE + PITCH, half: 11 };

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

/** Асфальт города: разметка посередине улиц нарисована в самой текстуре — без слоёв, лежащих впритык (не мерцает) */
function asphaltTex() {
  const N = 512, c = document.createElement('canvas'); c.width = N; c.height = N;
  const x = c.getContext('2d');
  x.fillStyle = '#3f3f46'; x.fillRect(0, 0, N, N);
  let sd = 11; const rnd = () => { sd = (sd * 16807) % 2147483647; return (sd - 1) / 2147483646; };
  for (let k = 0; k < 2500; k++) { x.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.16)' : 'rgba(255,255,255,0.05)'; x.fillRect(rnd() * N, rnd() * N, 2, 2); }
  // середина улицы — на краю плитки; штрихи пополам с каждой стороны, чтобы при повторе сложились в линию
  const px = N / PITCH, lw = Math.max(2, 0.25 * px), dash = 3 * px;
  x.fillStyle = 'rgba(245,245,244,0.85)';
  const clear = STREET / 2 * px; // на перекрёстке разметки нет
  for (let t = clear; t < N - clear; t += dash * 2) {
    x.fillRect(t, 0, dash, lw / 2); x.fillRect(t, N - lw / 2, dash, lw / 2);
    x.fillRect(0, t, lw / 2, dash); x.fillRect(N - lw / 2, t, lw / 2, dash);
  }
  // зебры у перекрёстков
  x.fillStyle = 'rgba(245,245,244,0.7)';
  const zw = 0.5 * px, zl = 3 * px, off = clear + 1 * px;
  for (let k = -5; k <= 5; k++) {
    const t = k * zw * 2;
    for (const a of [off, N - off - zl]) { x.fillRect(a, (t + N) % N, zl, zw); x.fillRect((t + N) % N, a, zw, zl); }
  }
  const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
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
  let cityCrowns = null; // кроны деревьев в городе: под Новый год их сменяют ёлки
  let seed = 9173;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const o = new THREE.Object3D();
  const col = new THREE.Color();

  // ---------- кварталы: плиты тротуаров выше асфальта, парки — зелёные кварталы ----------
  // Высоты разнесены (асфальт −0.3, тротуар −0.1, газон −0.05, площадь 0.03): слои не лежат впритык и не мерцают.
  const PARKS = new Set(['1,-1', '-2,1', '2,2', '-1,-3', '3,-2', '0,3', '2,-2', '-2,-4', '4,4', '1,5']);
  // достопримечательности стоят в своих кварталах: обычных домов там нет
  const LAND = { '2,-2': 'lattice', '1,-3': 'needle', '3,0': 'redTower', '-1,2': 'deco', '2,-1': 'twist', '0,3': 'wheel', '-1,-2': 'tv', '-2,-3': 'pyramid' };
  const half = (EDGE - STREET / 2); // половина стороны квартала
  const cells = [];
  for (let i = WEST; i <= EAST; i++) for (let j = -CELLS; j <= CELLS; j++) {
    let z1 = j * PITCH - half, z2 = j * PITCH + half;
    // кварталы у реки отступают от русла
    if (z2 > RIVER.z - RIVER.half - 6 && z1 < RIVER.z) z2 = RIVER.z - RIVER.half - 6;
    if (z1 < RIVER.z + RIVER.half + 6 && z2 > RIVER.z) z1 = RIVER.z + RIVER.half + 6;
    cells.push({ i, j, x1: i * PITCH - half, x2: i * PITCH + half, z1, z2, park: PARKS.has(`${i},${j}`), plaza: !i && !j, land: LAND[`${i},${j}`] });
  }
  const slab = (list, m, top) => {
    const im = new THREE.InstancedMesh(new THREE.BoxGeometry(1, 1, 1).translate(0, 0.5, 0), m, list.length);
    list.forEach((c, n) => { o.position.set((c.x1 + c.x2) / 2, -0.3, (c.z1 + c.z2) / 2); o.rotation.set(0, 0, 0); o.scale.set(c.x2 - c.x1, top + 0.3, c.z2 - c.z1); o.updateMatrix(); im.setMatrixAt(n, o.matrix); });
    im.receiveShadow = true; im.matrixAutoUpdate = false; scene.add(im);
  };
  slab(cells, lift(mat(0xb9b6b1, { roughness: 0.95 }), 1), -0.1); // тротуар каждого квартала
  const inner = (c, m) => ({ x1: c.x1 + m, x2: c.x2 - m, z1: c.z1 + m, z2: c.z2 - m });
  slab(cells.filter((c) => c.park).map((c) => inner(c, 4)), lift(mat(0x5fae5a, { roughness: 1 }), 2), -0.05); // парки
  slab(cells.filter((c) => !c.park && !c.plaza && Math.max(Math.abs(c.i), Math.abs(c.j)) === 1).map((c) => inner(c, 30)), lift(mat(0x6fb466, { roughness: 1 }), 2), -0.05); // дворы рядом с площадью

  // ---------- река с набережными и мостами на перекрёстках ----------
  {
    const span = 1200, rx = (CITY_X2 + 60 - 1000) / 2 + 30; // от пустыни на западе до моря
    const water = new THREE.Mesh(new THREE.BoxGeometry(span, 0.2, RIVER.half * 2), lift(new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.15, metalness: 0.5, emissive: 0x0c4a6e, emissiveIntensity: 0.15 }), 2));
    water.position.set(rx, -0.3, RIVER.z); scene.add(water);
    const bank = mat(0xd6d3d1, { roughness: 0.9 });
    for (const sz of [-1, 1]) {
      const b = new THREE.Mesh(new THREE.BoxGeometry(span, 0.6, 6), bank);
      b.position.set(rx, -0.1, RIVER.z + sz * (RIVER.half + 3)); b.receiveShadow = true; scene.add(b);
    }
    const bridgeM = mat(0xe7e5e4, { roughness: 0.7 }), cableM = mat(0xf8fafc, { roughness: 0.4, metalness: 0.4 });
    for (let k = WEST - 1; k <= EAST; k++) {
      const bx = EDGE + k * PITCH, len = RIVER.half * 2 + 12;
      const g = new THREE.Group();
      const deck = new THREE.Mesh(new THREE.BoxGeometry(STREET - 1, 0.8, len), bridgeM); deck.position.y = 0.4; g.add(deck);
      for (const sx of [-1, 1]) { const rail = new THREE.Mesh(new THREE.BoxGeometry(0.3, 1.1, len), cableM); rail.position.set(sx * (STREET / 2 - 0.7), 1.1, 0); g.add(rail); }
      if (k === 0 || k === -1) for (const pz of [-len / 4, len / 4]) {
        const pyl = new THREE.Mesh(new THREE.BoxGeometry(1.2, 16, 1.2), cableM); pyl.position.set(0, 8, pz); g.add(pyl);
      }
      g.position.set(bx, 0, RIVER.z); scene.add(g);
    }
  }

  // ---------- деревья: по краю кварталов вдоль улиц, в парках и вдоль набережной ----------
  {
    const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 3, 6); trunkGeo.translate(0, 1.5, 0);
    const crownGeo = new THREE.IcosahedronGeometry(2.4, 0); crownGeo.translate(0, 4.6, 0);
    const spots = [];
    for (const c of cells) {
      if (c.plaza) continue;
      const d = Math.max(Math.abs(c.i), Math.abs(c.j));
      if (c.park) {
        for (let k = 0; k < 40; k++) spots.push({ x: c.x1 + 8 + rnd() * (c.x2 - c.x1 - 16), z: c.z1 + 8 + rnd() * (c.z2 - c.z1 - 16), s: 0.8 + rnd() * 0.7 });
      } else if (d <= 2) {
        for (let t = c.x1 + 4; t < c.x2 - 2; t += 9) { spots.push({ x: t, z: c.z1 + 2.5, s: 0.7 }); spots.push({ x: t, z: c.z2 - 2.5, s: 0.7 }); }
        for (let t = c.z1 + 13; t < c.z2 - 11; t += 9) { spots.push({ x: c.x1 + 2.5, z: t, s: 0.7 }); spots.push({ x: c.x2 - 2.5, z: t, s: 0.7 }); }
      }
    }
    for (let t = CITY_X1; t < CITY_X2; t += 8) for (const sz of [-1, 1]) if (Math.abs(((t - EDGE) % PITCH + PITCH) % PITCH - PITCH / 2) < PITCH / 2 - STREET) spots.push({ x: t, z: RIVER.z + sz * (RIVER.half + 3.5), s: 0.65 });
    const trunks = new THREE.InstancedMesh(trunkGeo, mat(0x7c5a3c), spots.length);
    const crowns = new THREE.InstancedMesh(crownGeo, mat(0xffffff, { roughness: 0.95 }), spots.length);
    spots.forEach((t, k) => {
      o.position.set(t.x, -0.1, t.z); o.rotation.set(0, rnd() * 6, 0); o.scale.setScalar(t.s); o.updateMatrix();
      trunks.setMatrixAt(k, o.matrix); crowns.setMatrixAt(k, o.matrix);
      crowns.setColorAt(k, col.setHSL(0.27 + rnd() * 0.08, 0.5, 0.33 + rnd() * 0.12));
    });
    for (const m of [trunks, crowns]) { m.matrixAutoUpdate = false; scene.add(m); }
    cityCrowns = crowns;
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
  // дома на участках квартала, стоят ровно по сетке: у площади — невысокие, дальше — деловой центр со стеклянными башнями
  for (const c of cells) {
    if (c.park || c.plaza || c.land) continue;
    const d = Math.max(Math.abs(c.i), Math.abs(c.j));
    const [low, high] = c.i === WEST ? [6, 14] : d === 1 ? [8, 20] : d === 2 ? [22, 60] : [45, 130]; // к пустыне город становится ниже
    const lots = d === 1 ? [[-1, -1], [1, -1], [-1, 1], [1, 1]] : rnd() < 0.5 ? [[-1, -1], [1, -1], [-1, 1], [1, 1]] : [[0, -1], [0, 1]];
    const cx = (c.x1 + c.x2) / 2, cz = (c.z1 + c.z2) / 2, hw = (c.x2 - c.x1) / 2 - 6, hd = (c.z2 - c.z1) / 2 - 6;
    for (const [lx, lz] of lots) {
      if (d === 1 && rnd() < 0.25) continue; // часть участков — дворы
      const lw = lx ? hw : hw * 2, ld = lz ? hd : hd * 2;
      const w = lw * (0.6 + rnd() * 0.3), dd = ld * (0.6 + rnd() * 0.3);
      const x = cx + lx * hw / 2 * (lx ? 1 : 0), z = cz + lz * hd / 2;
      const h = low + rnd() * (high - low);
      const pick = rnd();
      if (d <= 1 || pick < 0.3) { put('stone', x, z, w, dd, h, -0.1, 0, tints[Math.floor(rnd() * tints.length)]); continue; }
      if (pick < 0.45) { const m = Math.min(w, dd); put('round', x, z, m, m, h, -0.1, 0, 0xffffff); if (h > 70) spires.push({ x, z, y: h, s: 1 }); continue; }
      const kind = rnd() < 0.5 ? 'glassA' : 'glassB';
      if (pick < 0.75 || h < 60) { put(kind, x, z, w, dd, h, -0.1, 0, 0xffffff); if (h > 80) spires.push({ x, z, y: h, s: 1 }); continue; }
      const h1 = h * 0.55, h2 = h * 0.3, h3 = h * 0.15;
      put(kind, x, z, w, dd, h1, -0.1, 0, 0xffffff);
      put(kind, x, z, w * 0.72, dd * 0.72, h2, h1, 0, 0xffffff);
      put(kind, x, z, w * 0.45, dd * 0.45, h3, h1 + h2, 0, 0xffffff);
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
    g.position.set(-PITCH, -0.1, -2 * PITCH); // в центре квартала
    scene.add(g);
  }

  buildLandmarks(scene, windows);
  return { cityCrowns };
}

/** Сдвиг глубины: плоскость, лежащая чуть выше соседней, всегда рисуется поверх неё (без мерцания вдали) */
function lift(m, k) { m.polygonOffset = true; m.polygonOffsetFactor = -k; m.polygonOffsetUnits = -k; return m; }

/** Балка между двумя точками (для решётчатых башен и колеса обозрения) */
function beam(g, m, a, b, t) {
  const d = new THREE.Vector3().subVectors(b, a), len = d.length();
  const o = new THREE.Mesh(new THREE.BoxGeometry(t, len, t), m);
  o.position.copy(a).addScaledVector(d, 0.5);
  o.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.normalize());
  g.add(o); return o;
}
const V = (x, y, z) => new THREE.Vector3(x, y, z);

/** Светящийся вечером материал: попадает в windows, как окна домов */
function glow(windows, color, emissive) {
  const m = new THREE.MeshStandardMaterial({ color, emissive, emissiveIntensity: 0, roughness: 0.4 });
  windows.push({ material: m }); return m;
}

/**
 * Края города: на западе — пустыня с дюнами и столовыми скалами, на востоке — пляж, маяк и море с яхтами.
 * Земля разных зон не перекрывается: асфальт заканчивается там, где начинается песок.
 */
function buildEdges(scene, windows) {
  let seed = 4421;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const o = new THREE.Object3D();
  const plane = (x1, x2, m, y = -0.3) => { const p = new THREE.Mesh(new THREE.PlaneGeometry(x2 - x1, 2000), m); p.rotation.x = -Math.PI / 2; p.position.set((x1 + x2) / 2, y, 0); p.receiveShadow = true; scene.add(p); return p; };
  plane(-1000, CITY_X1, mat(0xe3c08a, { roughness: 1 })); // пустыня
  const BEACH = CITY_X2 + 45;
  plane(CITY_X2, BEACH, mat(0xf1dcae, { roughness: 1 })); // пляж
  plane(BEACH, 1000, new THREE.MeshStandardMaterial({ color: 0x1e63c4, roughness: 0.1, metalness: 0.55, emissive: 0x082f49, emissiveIntensity: 0.2 })); // море
  // дюны: пологие холмы песка, ближе к городу — ниже
  {
    const geo = new THREE.SphereGeometry(1, 16, 8, 0, Math.PI * 2, 0, Math.PI / 2);
    const list = [];
    for (let k = 0; k < 70; k++) { const x = CITY_X1 - 40 - rnd() * 560; list.push({ x, z: -900 + rnd() * 1800, w: 25 + rnd() * 45, h: 2 + (CITY_X1 - x) / 60 * (0.5 + rnd()) }); }
    const im = new THREE.InstancedMesh(geo, mat(0xd9b273, { roughness: 1, flatShading: true }), list.length);
    list.forEach((d, n) => { o.position.set(d.x, -0.35, d.z); o.rotation.set(0, rnd() * 3, 0); o.scale.set(d.w, d.h, d.w * (0.5 + rnd() * 0.5)); o.updateMatrix(); im.setMatrixAt(n, o.matrix); });
    im.receiveShadow = true; scene.add(im);
  }
  // столовые скалы на горизонте пустыни: плоские вершины, красный песчаник
  {
    const geo = new THREE.CylinderGeometry(0.8, 1, 1, 7); geo.translate(0, 0.5, 0);
    const list = [];
    for (let k = 0; k < 14; k++) list.push({ x: -820 - rnd() * 150, z: -800 + k * 120 + rnd() * 60, w: 50 + rnd() * 80, h: 35 + rnd() * 55 });
    const im = new THREE.InstancedMesh(geo, mat(0xb4532a, { roughness: 1, flatShading: true }), list.length);
    list.forEach((d, n) => { o.position.set(d.x, -0.3, d.z); o.rotation.set(0, rnd() * 3, 0); o.scale.set(d.w, d.h, d.w * (0.6 + rnd() * 0.4)); o.updateMatrix(); im.setMatrixAt(n, o.matrix); });
    scene.add(im);
  }
  // кактусы у края пустыни
  {
    const cm = mat(0x3f7d3a, { roughness: 0.9 });
    for (let k = 0; k < 24; k++) {
      const g = new THREE.Group(), h = 3 + rnd() * 3;
      const trunk = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 0.45, h, 8), cm); trunk.position.y = h / 2; g.add(trunk);
      for (const sx of [-1, 1]) { const arm = new THREE.Mesh(new THREE.CylinderGeometry(0.28, 0.28, h * 0.4, 6), cm); arm.position.set(sx * 0.8, h * 0.55, 0); g.add(arm); }
      g.position.set(CITY_X1 - 15 - rnd() * 200, -0.3, -500 + rnd() * 1000); scene.add(g);
    }
  }
  // маяк на пляже и яхты в море
  {
    const g = new THREE.Group();
    for (let k = 0; k < 6; k++) { const seg = new THREE.Mesh(new THREE.CylinderGeometry(3.2 - k * 0.3, 3.5 - k * 0.3, 5, 16), mat(k % 2 ? 0xdc2626 : 0xf8fafc)); seg.position.y = 2.5 + k * 5; g.add(seg); }
    const lamp = new THREE.Mesh(new THREE.CylinderGeometry(1.8, 1.8, 3, 12), glow(windows, 0xfef9c3, 0xfde047)); lamp.position.y = 31.5; g.add(lamp);
    const cap = new THREE.Mesh(new THREE.ConeGeometry(2.4, 3, 12), mat(0x1f2937)); cap.position.y = 34.5; g.add(cap);
    g.position.set(CITY_X2 + 25, -0.3, -260); scene.add(g);
    const hull = mat(0xf8fafc), sail = mat(0xffffff, { side: THREE.DoubleSide });
    for (let k = 0; k < 7; k++) {
      const b = new THREE.Group();
      const h = new THREE.Mesh(new THREE.BoxGeometry(9, 1.6, 3), hull); h.position.y = 0.6; b.add(h);
      const sh = new THREE.Shape(); sh.moveTo(0, 0); sh.lineTo(0, 11); sh.lineTo(5, 0); sh.lineTo(0, 0);
      const sl = new THREE.Mesh(new THREE.ShapeGeometry(sh), sail); sl.position.set(-1.5, 1.4, 0); b.add(sl);
      b.position.set(BEACH + 60 + rnd() * 300, -0.3, -600 + rnd() * 1200); b.rotation.y = rnd() * 6; scene.add(b);
    }
  }
}

/**
 * Достопримечательности: каждая стоит в центре своего квартала, на сетке, ни одна — на дороге.
 * Решётчатая башня, игла-сверхнебоскрёб, красно-белая телебашня, ступенчатый небоскрёб ар-деко,
 * закрученная башня, колесо обозрения, стеклянная пирамида.
 */
function buildLandmarks(scene, windows) {
  const at = (i, j) => ({ x: i * PITCH, z: j * PITCH });
  // решётчатая башня 150 м: четыре ноги, площадки, шпиль
  {
    const { x, z } = at(2, -2), g = new THREE.Group(), m = mat(0x8a6a48, { metalness: 0.45, roughness: 0.55 });
    const lvls = [[0, 28], [52, 10], [100, 4], [142, 0.8]];
    for (let L = 0; L < lvls.length - 1; L++) {
      const [y1, r1] = lvls[L], [y2, r2] = lvls[L + 1];
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) {
        beam(g, m, V(sx * r1, y1, sz * r1), V(sx * r2, y2, sz * r2), L ? 1.6 : 3);
      }
      // косые связи на каждой грани
      for (let f = 0; f < 4; f++) {
        const c = [[1, 1], [1, -1], [-1, -1], [-1, 1]], [ax, az] = c[f], [bx, bz] = c[(f + 1) % 4];
        for (let q = 0; q < 3; q++) {
          const t1 = q / 3, t2 = (q + 1) / 3, ra = r1 + (r2 - r1) * t1, rb = r1 + (r2 - r1) * t2, ya = y1 + (y2 - y1) * t1, yb = y1 + (y2 - y1) * t2;
          beam(g, m, V(ax * ra, ya, az * ra), V(bx * rb, yb, bz * rb), 0.6);
          beam(g, m, V(bx * ra, ya, bz * ra), V(ax * rb, yb, az * rb), 0.6);
        }
      }
    }
    const lit = glow(windows, 0xfcd34d, 0xf59e0b);
    for (const [y, r] of [[52, 12], [100, 5]]) { const p = new THREE.Mesh(new THREE.BoxGeometry(r * 2 + 2, 2.4, r * 2 + 2), lit); p.position.y = y; g.add(p); }
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.9, 18, 6), m); sp.position.y = 151; g.add(sp);
    g.position.set(x, -0.05, z); scene.add(g);
  }
  // игла 330 м: ступенчатые ярусы вокруг ядра, светящиеся окна, шпиль
  {
    const { x, z } = at(1, -3), g = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: 0xcbd5e1, metalness: 0.75, roughness: 0.2, emissive: 0x93c5fd, emissiveIntensity: 0 });
    windows.push({ material: m });
    let y = 0;
    for (let k = 0; k < 11; k++) {
      const r = 18 - k * 1.5, h = 30 - k * 0.8;
      const c = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.94, r, h, 3 + 3, 1), m); c.position.y = y + h / 2; c.rotation.y = k * 0.35; g.add(c);
      y += h;
    }
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.4, 2.2, 60, 8), mat(0xe5e7eb, { metalness: 0.8, roughness: 0.2 })); sp.position.y = y + 30; g.add(sp);
    const red = new THREE.Mesh(new THREE.SphereGeometry(1.2, 8, 6), new THREE.MeshBasicMaterial({ color: 0xef4444 })); red.position.y = y + 61; g.add(red);
    g.position.set(x, -0.1, z); scene.add(g);
  }
  // красно-белая решётчатая башня 220 м
  {
    const { x, z } = at(3, 0), g = new THREE.Group();
    const red = mat(0xe4572e, { roughness: 0.6 }), white = mat(0xf8fafc, { roughness: 0.6 });
    const pts = [[0, 24], [40, 16], [80, 10], [120, 7], [150, 5], [180, 3], [215, 1]];
    for (let L = 0; L < pts.length - 1; L++) {
      const [y1, r1] = pts[L], [y2, r2] = pts[L + 1], m = L % 2 ? white : red;
      for (const [sx, sz] of [[1, 1], [1, -1], [-1, 1], [-1, -1]]) beam(g, m, V(sx * r1, y1, sz * r1), V(sx * r2, y2, sz * r2), 1.4);
      for (let f = 0; f < 4; f++) {
        const c = [[1, 1], [1, -1], [-1, -1], [-1, 1]], [ax, az] = c[f], [bx, bz] = c[(f + 1) % 4];
        beam(g, m, V(ax * r1, y1, az * r1), V(bx * r2, y2, bz * r2), 0.5);
        beam(g, m, V(bx * r1, y1, bz * r1), V(ax * r2, y2, az * r2), 0.5);
      }
    }
    const lit = glow(windows, 0xf8fafc, 0xfb923c);
    for (const [y, w] of [[118, 18], [178, 9]]) { const d = new THREE.Mesh(new THREE.CylinderGeometry(w, w, 7, 8), lit); d.position.y = y; g.add(d); }
    g.position.set(x, -0.1, z); scene.add(g);
  }
  // ар-деко: уступы, светлый камень, корона из светящихся арок и шпиль
  {
    const { x, z } = at(-1, 2), g = new THREE.Group();
    const wt = windowTextures(517);
    let y = 0;
    for (const [w, h] of [[44, 70], [34, 60], [26, 45], [18, 30], [11, 22]]) {
      // окна одного размера на всех уступах: повтор текстуры по ширине и высоте яруса
      const rep = (t) => { const c = t.clone(); c.repeat.set(w / 11, h / 22); c.needsUpdate = true; return c; };
      const stone = new THREE.MeshStandardMaterial({ color: 0xe7e0d3, map: rep(wt.day), emissive: 0xffe7a8, emissiveMap: rep(wt.night), emissiveIntensity: 0, roughness: 0.8 });
      windows.push({ material: stone });
      const roof = mat(0xd6cfc1);
      const b = new THREE.Mesh(new THREE.BoxGeometry(w, h, w), [stone, stone, roof, roof, stone, stone]); b.position.y = y + h / 2; g.add(b); y += h;
    }
    const crown = glow(windows, 0xfef3c7, 0xfbbf24);
    for (let k = 0; k < 4; k++) { const c = new THREE.Mesh(new THREE.CylinderGeometry(4.5 - k, 5.5 - k, 6, 4), crown); c.position.y = y + 3 + k * 6; c.rotation.y = Math.PI / 4; g.add(c); }
    const sp = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 1, 40, 6), mat(0xe5e7eb, { metalness: 0.8 })); sp.position.y = y + 44; g.add(sp);
    g.position.set(x, -0.1, z); scene.add(g);
  }
  // закрученная башня: этажи, каждый повёрнут на 4°
  {
    const { x, z } = at(2, -1), g = new THREE.Group();
    const m = new THREE.MeshStandardMaterial({ color: 0x67e8f9, metalness: 0.6, roughness: 0.15, emissive: 0x22d3ee, emissiveIntensity: 0 });
    windows.push({ material: m });
    const slab = mat(0xf1f5f9);
    for (let k = 0; k < 36; k++) {
      const f = new THREE.Mesh(new THREE.BoxGeometry(24, 4.2, 24), m); f.position.y = 2.2 + k * 4.6; f.rotation.y = k * 0.07; g.add(f);
      const e = new THREE.Mesh(new THREE.BoxGeometry(24.6, 0.4, 24.6), slab); e.position.y = 4.5 + k * 4.6; e.rotation.y = k * 0.07; g.add(e);
    }
    g.position.set(x, -0.1, z); scene.add(g);
  }
  // колесо обозрения в парке за рекой
  {
    const { x, z } = at(0, 3), g = new THREE.Group(), R = 30, cy = R + 6;
    const steel = mat(0xf1f5f9, { metalness: 0.6, roughness: 0.3 });
    const rim = new THREE.Mesh(new THREE.TorusGeometry(R, 0.7, 8, 64), glow(windows, 0xf8fafc, 0xa78bfa)); rim.position.y = cy; g.add(rim);
    const cols = [0xef4444, 0xf59e0b, 0x22c55e, 0x3b82f6, 0xa855f7, 0xec4899];
    for (let k = 0; k < 18; k++) {
      const a = (k / 18) * Math.PI * 2, px = Math.cos(a) * R, py = cy + Math.sin(a) * R;
      beam(g, steel, V(0, cy, 0), V(px, py, 0), 0.35);
      const cab = new THREE.Mesh(new THREE.BoxGeometry(2.6, 3, 2.6), mat(cols[k % cols.length], { roughness: 0.5 })); cab.position.set(px, py - 2.2, 0); g.add(cab);
    }
    for (const sz of [-1, 1]) { beam(g, steel, V(-14, 0, sz * 6), V(0, cy, 0), 1.2); beam(g, steel, V(14, 0, sz * 6), V(0, cy, 0), 1.2); }
    g.position.set(x, -0.05, z); scene.add(g);
  }
  // стеклянная пирамида у края пустыни
  {
    const { x, z } = at(-2, -3);
    const m = new THREE.MeshStandardMaterial({ color: 0xbfdbfe, metalness: 0.5, roughness: 0.1, emissive: 0x60a5fa, emissiveIntensity: 0, flatShading: true });
    windows.push({ material: m });
    const p = new THREE.Mesh(new THREE.ConeGeometry(48, 60, 4), m); p.position.set(x, 29.9, z); p.rotation.y = Math.PI / 4; scene.add(p);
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
  return g;
}

/**
 * Строит мир офиса. Возвращает { walls, windows, tower, plaza }:
 * walls — прямоугольники, сквозь которые нельзя пройти; windows — что светится вечером; tower — бизнес-центр.
 */
export function buildOfficeWorld(scene) {
  const walls = [];
  const windows = [];
  const wall = (x, z, w, d) => walls.push({ x1: x - w / 2, z1: z - d / 2, x2: x + w / 2, z2: z + d / 2 });

  // асфальт города (ниже всего), кварталы — плиты поверх него; площадь — центральный квартал
  const gTex = asphaltTex(); const rep = 2000 / PITCH; gTex.repeat.set(rep, rep);
  const off = -(((1000 + EDGE) / PITCH) % 1); gTex.offset.set(off, off); // середина улиц — на краю плитки текстуры
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(2000, 2000), new THREE.MeshStandardMaterial({ color: 0xffffff, map: gTex, roughness: 0.92 }));
  ground.rotation.x = -Math.PI / 2; ground.position.y = -0.3; ground.receiveShadow = true;
  // плитка асфальта считается от −1000, поэтому обрезаем саму плоскость по краям города, не сдвигая текстуру
  { const g = ground.geometry, pos = g.attributes.position, uv = g.attributes.uv;
    for (let k = 0; k < pos.count; k++) { const x = Math.min(CITY_X2, Math.max(CITY_X1, pos.getX(k))); pos.setX(k, x); uv.setX(k, (x + 1000) / 2000); }
    pos.needsUpdate = uv.needsUpdate = true; }
  scene.add(ground);
  buildEdges(scene, windows);
  const plazaTex = surfaceTex('tiles', 24);
  const plaza = new THREE.Mesh(new THREE.BoxGeometry(PLAZA * 2 + 2.4, 0.33, PLAZA * 2 + 2.4),
    [mat(0xb9b6b1), mat(0xb9b6b1), new THREE.MeshStandardMaterial({ color: 0xffffff, map: plazaTex, roughness: 0.95 }), mat(0xb9b6b1), mat(0xb9b6b1), mat(0xb9b6b1)]);
  plaza.position.y = 0.03 - 0.33 / 2; plaza.receiveShadow = true; scene.add(plaza);

  // живая изгородь по краю площади: дальше не уйти
  const hedge = mat(0x3f8f4f, { roughness: 1 });
  for (const [w, d, x, z] of [[PLAZA * 2 + 2, 1.2, 0, -PLAZA], [PLAZA * 2 + 2, 1.2, 0, PLAZA], [1.2, PLAZA * 2, -PLAZA, 0], [1.2, PLAZA * 2, PLAZA, 0]]) {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, 1.1, d), hedge);
    m.position.set(x, 0.55, z); m.castShadow = true; m.receiveShadow = true; scene.add(m);
    wall(x, z, w, d);
  }
  // деревья по площади (не перед входом)
  const plazaTrees = [];
  for (const [x, z, s] of [[-30, 30, 1.1], [-38, 10, 1], [-34, -22, 1.2], [30, 32, 1], [38, 8, 1.15], [34, -26, 1], [-14, 36, 0.9], [16, 38, 0.95], [0, -38, 1.1], [-24, -38, 0.9], [24, -38, 1]]) {
    plazaTrees.push({ g: tree(scene, x, z, s), x, z, s });
    wall(x, z, 0.8 * s, 0.8 * s);
  }

  const { cityCrowns } = buildPanorama(scene, windows);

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

  // новогодний двор: строится только в сезон (с 20 декабря по 15 января), включает office-app.js
  const newYear = makeNewYear(scene, { plazaTrees, cityCrowns, walls, tower, plaza: PLAZA });
  return { walls, windows, tower, plaza: PLAZA, resizeTower, newYear };
}
