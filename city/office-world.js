// Мир Blocko Office: площадь перед бизнес-центром, сам бизнес-центр и неподвижная панорама города вокруг.
// Панорама — фон для вида из окон: без машин, жителей и анимации, всего несколько моделей на весь город.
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

/**
 * Неподвижный город вокруг площади: дома трёх классов высоты, каждый класс — одна модель на все дома.
 * Окна дома светятся вечером: материал попадает в windows, как окна бизнес-центра.
 */
function buildPanorama(scene, windows) {
  let seed = 9173;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const CLASSES = [
    { h: [12, 22], rep: [2, 2] },
    { h: [24, 42], rep: [2, 4] },
    { h: [46, 80], rep: [2, 7] },
  ];
  const spots = [[], [], []];
  // Кольца кварталов: ближе — ниже, дальше — выше, чтобы из окон был виден горизонт с небоскрёбами
  for (const [r0, r1, count, bias] of [[78, 130, 46, 0], [130, 200, 60, 1], [200, 300, 70, 2]]) {
    for (let i = 0; i < count; i++) {
      const a = (i / count) * Math.PI * 2 + rnd() * 0.08;
      const r = r0 + rnd() * (r1 - r0);
      const k = Math.min(2, Math.max(0, bias + (rnd() < 0.25 ? -1 : rnd() < 0.2 ? 1 : 0)));
      spots[k].push({ x: Math.cos(a) * r, z: Math.sin(a) * r, a });
    }
  }
  const roofMat = mat(0x71717a, { roughness: 0.9 });
  const tints = [0xf5f5f4, 0xe2e8f0, 0xdbeafe, 0xfef3c7, 0xe7e5e4, 0xd1fae5];
  const o = new THREE.Object3D();
  const col = new THREE.Color();
  CLASSES.forEach((cls, k) => {
    const list = spots[k];
    if (!list.length) return;
    const { day, night } = windowTextures(31 + k * 7);
    const geo = new THREE.BoxGeometry(1, 1, 1);
    geo.translate(0, 0.5, 0);
    const uv = geo.attributes.uv;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * cls.rep[0], uv.getY(i) * cls.rep[1]);
    const wallMat = new THREE.MeshStandardMaterial({ map: day, emissive: 0xffe7a8, emissiveMap: night, emissiveIntensity: 0, roughness: 0.75, metalness: 0.05 });
    // крыша и низ без окон: группы граней BoxGeometry — +x, −x, +y, −y, +z, −z
    const im = new THREE.InstancedMesh(geo, [wallMat, wallMat, roofMat, roofMat, wallMat, wallMat], list.length);
    list.forEach((p, n) => {
      const w = 14 + rnd() * 12, d = 14 + rnd() * 12;
      const h = cls.h[0] + rnd() * (cls.h[1] - cls.h[0]);
      o.position.set(p.x, 0, p.z);
      o.rotation.set(0, -p.a, 0);
      o.scale.set(w, h, d);
      o.updateMatrix();
      im.setMatrixAt(n, o.matrix);
      im.setColorAt(n, col.set(tints[Math.floor(rnd() * tints.length)]));
    });
    im.castShadow = false; im.receiveShadow = false;
    im.matrixAutoUpdate = false;
    scene.add(im);
    windows.push({ material: wallMat });
  });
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
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(900, 900), mat(0xd4d4d8, { roughness: 1 }));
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
