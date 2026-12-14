// Мир Blocko City: дороги, бизнес-центр, бизнесы, участки, деревья, фоновый трафик.
// Только картинка и геометрия (стены, двери, маршруты GPS). Логика игры — в city-app.js.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

export { THREE };

export const CELL = 44; // квартал 36 + дорога 8
export const ROAD = 8;
export const BLOCK = CELL - ROAD;
export const N = 5; // 5×5 кварталов
export const HALF = (N * CELL) / 2;

// Цвета в стиле Blocko: нейтральная серая основа и один синий акцент
export const COLORS = {
  ground: 0xe4e4e7, grass: 0xa7d7a9, road: 0x3f3f46, line: 0xfafafa, walk: 0xd4d4d8,
  wall: 0xfafafa, wallDark: 0x27272a, glass: 0x93c5fd, accent: 0x3b82f6, indigo: 0x6366f1,
  roof: 0x52525b, wood: 0xb08968, leaf: 0x4ade80, trunk: 0x8b5e3c,
};

export const roadX = (i) => i * CELL - HALF; // i = 0..N — линии дорог
export const blockCenter = (j) => (j + 0.5) * CELL - HALF;

/** Кварталы: что где стоит */
export const PLACES = {
  office: { block: [2, 2], name: 'Бизнес-центр «Blocko City»' },
  restaurant: { block: [1, 2] }, cafe: { block: [2, 1] }, fuel: { block: [3, 2] }, bikes: { block: [2, 3] },
  carDealer: { block: [1, 1] }, builder: { block: [3, 3] }, park: { block: [0, 0] }, tower: { block: [4, 4] },
};
const RESIDENTIAL = [[0, 2], [0, 3], [0, 4], [1, 3], [1, 4], [3, 0], [4, 0], [4, 1], [4, 2], [3, 1], [0, 1], [1, 0], [2, 0], [2, 4], [3, 4], [4, 3]];

export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < String(s).length; i++) { h ^= String(s).charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}
export function colorOf(id) {
  const hues = [217, 239, 199, 160, 32, 350, 262, 142, 12, 188];
  return new THREE.Color().setHSL(hues[hashStr(id) % hues.length] / 360, 0.62, 0.52);
}

/** Участки домов: 4 на квартал; у каждого героя свой по его id */
export const LOTS = [];
for (const [j, k] of RESIDENTIAL) {
  const cx = blockCenter(j), cz = blockCenter(k);
  for (const [dx, dz] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) LOTS.push({ x: cx + dx, z: cz + dz });
}
export const lotOf = (uid) => LOTS[hashStr(uid) % LOTS.length];

// ---------- надписи ----------
export function labelSprite(text, { size = 28, color = '#18181b', bg = 'rgba(255,255,255,0.92)', scale = 1 } = {}) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = `600 ${size}px Inter, system-ui, sans-serif`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + size;
  c.width = w; c.height = size * 1.7;
  ctx.font = font;
  ctx.fillStyle = bg;
  const r = size * 0.55;
  ctx.beginPath();
  ctx.roundRect(0, 0, c.width, c.height, r);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, size / 2, c.height / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  s.scale.set((c.width / 40) * scale, (c.height / 40) * scale, 1);
  s.renderOrder = 10;
  return s;
}

const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...extra });
function box(w, h, d, color, extra) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof color === 'object' ? color : mat(color, extra));
  m.castShadow = true; m.receiveShadow = true;
  return m;
}

/**
 * Строит мир. Возвращает сцену и всё, что нужно игре:
 * walls — прямоугольники, сквозь которые нельзя пройти; places — входы зданий; desks — рабочие места.
 */
export function buildWorld(scene) {
  const walls = []; // {x1,z1,x2,z2}
  const places = {}; // type → {x, z, name, door:{x,z}}
  const animated = [];
  const windows = [];
  const wall = (x, z, w, d) => walls.push({ x1: x - w / 2, z1: z - d / 2, x2: x + w / 2, z2: z + d / 2 });

  // Земля, кварталы, дороги
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(N * CELL + 200, N * CELL + 200), mat(COLORS.ground));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  scene.add(ground);
  for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
    const g = new THREE.Mesh(new THREE.PlaneGeometry(BLOCK, BLOCK), mat(COLORS.grass));
    g.rotation.x = -Math.PI / 2; g.position.set(blockCenter(j), 0.02, blockCenter(k)); g.receiveShadow = true;
    scene.add(g);
  }
  const roadMat = mat(COLORS.road);
  const lineMat = new THREE.MeshBasicMaterial({ color: COLORS.line });
  for (let i = 0; i <= N; i++) {
    for (const vertical of [true, false]) {
      const r = new THREE.Mesh(new THREE.PlaneGeometry(vertical ? ROAD : N * CELL + ROAD, vertical ? N * CELL + ROAD : ROAD), roadMat);
      r.rotation.x = -Math.PI / 2; r.receiveShadow = true;
      r.position.set(vertical ? roadX(i) : 0, 0.03, vertical ? 0 : roadX(i));
      scene.add(r);
      for (let s = -HALF; s < HALF; s += 6) {
        const l = new THREE.Mesh(new THREE.PlaneGeometry(vertical ? 0.3 : 2.4, vertical ? 2.4 : 0.3), lineMat);
        l.rotation.x = -Math.PI / 2;
        l.position.set(vertical ? roadX(i) : s + 3, 0.05, vertical ? s + 3 : roadX(i));
        scene.add(l);
      }
    }
  }
  // Граница города
  const edge = HALF + ROAD / 2;
  wall(0, -edge - 1, 2 * edge + 4, 2); wall(0, edge + 1, 2 * edge + 4, 2);
  wall(-edge - 1, 0, 2, 2 * edge + 4); wall(edge + 1, 0, 2, 2 * edge + 4);

  // Деревья
  const trunkGeo = new THREE.CylinderGeometry(0.25, 0.35, 2, 6);
  const leafGeo = new THREE.IcosahedronGeometry(1.6, 0);
  const trunkMat = mat(COLORS.trunk), leafMat = mat(COLORS.leaf, { flatShading: true });
  function tree(x, z, s = 1) {
    const t = new THREE.Group();
    const tr = new THREE.Mesh(trunkGeo, trunkMat); tr.position.y = 1; tr.castShadow = true;
    const lf = new THREE.Mesh(leafGeo, leafMat); lf.position.y = 2.8; lf.castShadow = true;
    t.add(tr, lf); t.position.set(x, 0, z); t.scale.setScalar(s);
    scene.add(t);
  }
  for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
    const cx = blockCenter(j), cz = blockCenter(k);
    for (const [dx, dz] of [[-16, -16], [16, -16], [-16, 16], [16, 16]]) tree(cx + dx, cz + dz, 0.8 + (hashStr(`${j}${k}${dx}${dz}`) % 5) / 10);
  }

  // Здание с подписью и входом на юг (к дороге)
  function building(type, name, { w = 20, d = 16, h = 8, color = COLORS.wall, accent = COLORS.accent, sign } = {}) {
    const [j, k] = PLACES[type].block;
    const x = blockCenter(j), z = blockCenter(k);
    const g = new THREE.Group();
    const body = box(w, h, d, color); body.position.y = h / 2; g.add(body);
    const band = box(w + 0.2, 0.8, d + 0.2, accent); band.position.y = h - 0.4; g.add(band);
    const door = box(3, 3.2, 0.3, COLORS.wallDark); door.position.set(0, 1.6, d / 2 + 0.1); g.add(door);
    for (let i = -w / 2 + 3; i <= w / 2 - 3; i += 4) {
      if (Math.abs(i) < 2.5) continue;
      const win = box(2, 1.6, 0.2, mat(COLORS.glass, { emissive: 0xfff3c4, emissiveIntensity: 0 }));
      win.position.set(i, h / 2, d / 2 + 0.1); g.add(win); windows.push(win);
    }
    const label = labelSprite(sign || name, { size: 30, color: '#ffffff', bg: 'rgba(37,99,235,0.95)' });
    label.position.set(0, h + 2, 0); g.add(label);
    g.position.set(x, 0, z);
    scene.add(g);
    wall(x, z, w, d);
    places[type] = { type, name, x, z, door: { x, z: z + d / 2 + 2.5 }, group: g };
    return g;
  }

  building('restaurant', 'Ресторан', { w: 22, color: 0xfafafa });
  building('cafe', 'Кофейня', { w: 14, d: 12, h: 6, color: 0xf5efe6, accent: 0xb08968 });
  building('carDealer', 'Автосалон', { w: 26, d: 16, h: 7, accent: COLORS.indigo });
  building('builder', 'Стройфирма', { w: 18, d: 14, h: 7, color: 0xfef3c7, accent: 0xf59e0b });
  building('bikes', 'Прокат велосипедов', { w: 14, d: 10, h: 5, accent: 0x22c55e });

  // Заправка: навес и колонки
  {
    const [j, k] = PLACES.fuel.block;
    const x = blockCenter(j), z = blockCenter(k);
    const g = new THREE.Group();
    const roof = box(18, 0.8, 10, COLORS.wall); roof.position.y = 5; g.add(roof);
    const band = box(18.2, 0.5, 10.2, 0xef4444); band.position.y = 4.6; g.add(band);
    for (const px of [-6, 6]) { const p = box(0.6, 5, 0.6, COLORS.roof); p.position.set(px, 2.5, 0); g.add(p); }
    for (const px of [-3, 3]) { const pump = box(1.2, 2, 0.8, 0xef4444); pump.position.set(px, 1, 0); g.add(pump); }
    const shop = box(8, 4, 6, COLORS.wall); shop.position.set(0, 2, -9); g.add(shop);
    const label = labelSprite('Заправка', { size: 30, color: '#fff', bg: 'rgba(220,38,38,0.95)' }); label.position.set(0, 7.5, 0); g.add(label);
    g.position.set(x, 0, z); scene.add(g);
    wall(x, z - 9, 8, 6); wall(x - 3, z, 1.2, 0.8); wall(x + 3, z, 1.2, 0.8);
    places.fuel = { type: 'fuel', name: 'Заправка', x, z, door: { x, z: z + 4 }, group: g };
  }

  // Парк аттракционов: карусель и подвесная дорога
  {
    const [j, k] = PLACES.park.block;
    const x = blockCenter(j), z = blockCenter(k);
    const g = new THREE.Group();
    const base = box(10, 0.6, 10, COLORS.wall); base.position.y = 0.3; g.add(base);
    const pole = box(0.6, 6, 0.6, COLORS.accent); pole.position.y = 3; g.add(pole);
    const top = new THREE.Mesh(new THREE.ConeGeometry(5.5, 2, 12), mat(0xef4444)); top.position.y = 6.8; top.castShadow = true; g.add(top);
    const spin = new THREE.Group(); spin.position.y = 0.6; g.add(spin);
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const seat = box(1.2, 1.2, 1.2, [0x3b82f6, 0xf59e0b, 0x22c55e, 0xec4899][i % 4]);
      seat.position.set(Math.cos(a) * 4, 1.6, Math.sin(a) * 4); spin.add(seat);
    }
    animated.push((t) => { spin.rotation.y = t * 0.6; });
    // подвесная дорога
    for (const px of [-14, 14]) { const p = box(0.8, 9, 0.8, COLORS.roof); p.position.set(px, 4.5, -10); g.add(p); }
    const cable = box(28, 0.1, 0.1, COLORS.wallDark); cable.position.set(0, 9, -10); g.add(cable);
    const cabin = box(1.6, 1.4, 1.6, 0xf59e0b); cabin.position.set(0, 8, -10); g.add(cabin);
    animated.push((t) => { cabin.position.x = Math.sin(t * 0.4) * 12; });
    const label = labelSprite('Парк аттракционов', { size: 30, color: '#fff', bg: 'rgba(219,39,119,0.95)' }); label.position.set(0, 11, 0); g.add(label);
    g.position.set(x, 0, z); scene.add(g);
    wall(x, z, 10, 10);
    places.park = { type: 'park', name: 'Парк аттракционов', x, z, door: { x, z: z + 7 }, group: g };
  }

  // Смотровая башня
  {
    const [j, k] = PLACES.tower.block;
    const x = blockCenter(j), z = blockCenter(k);
    const g = new THREE.Group();
    const legMat = mat(0x52525b);
    for (const [lx, lz] of [[-4, -4], [4, -4], [-4, 4], [4, 4]]) {
      const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.3, 0.6, 40, 6), legMat);
      leg.position.set(lx * 0.55, 20, lz * 0.55); leg.rotation.z = lx * -0.02; leg.rotation.x = lz * 0.02; leg.castShadow = true; g.add(leg);
    }
    for (const y of [12, 26]) { const deck = box(7, 0.6, 7, COLORS.wall); deck.position.y = y; g.add(deck); }
    const topDeck = box(8, 2, 8, COLORS.accent); topDeck.position.y = 40; g.add(topDeck);
    const spire = new THREE.Mesh(new THREE.ConeGeometry(0.6, 8, 6), legMat); spire.position.y = 45; g.add(spire);
    const label = labelSprite('Смотровая башня', { size: 30, color: '#fff', bg: 'rgba(37,99,235,0.95)' }); label.position.set(0, 6, 7); g.add(label);
    g.position.set(x, 0, z); scene.add(g);
    wall(x, z, 6, 6);
    places.tower = { type: 'tower', name: 'Смотровая башня', x, z, door: { x, z: z + 6 }, top: { x, y: 42, z }, group: g };
  }

  // Бизнес-центр «Blocko City»: стеклянное лобби с ресепшеном и лифтом, наверху этажи-офисы (по вкладкам доски)
  const desks = []; // столы теперь на этажах (city-rooms.js)
  let setFloors = () => {};
  {
    const [j, k] = PLACES.office.block;
    const x = blockCenter(j), z = blockCenter(k);
    const W = 28, D = 24, H1 = 4.5, FH = 3.25;
    const g = new THREE.Group();
    const floor = box(W, 0.2, D, 0xf4f4f5); floor.position.y = 0.1; g.add(floor);
    const glass = mat(COLORS.glass, { transparent: true, opacity: 0.28, roughness: 0.1 });
    const side = (w, d, px, pz) => { const m = box(w, H1, d, glass); m.castShadow = false; m.position.set(px, H1 / 2, pz); g.add(m); };
    side(W, 0.3, 0, -D / 2); side(0.3, D, -W / 2, 0); side(0.3, D, W / 2, 0);
    side(W / 2 - 2.5, 0.3, -(W / 4 + 1.25), D / 2); side(W / 2 - 2.5, 0.3, W / 4 + 1.25, D / 2);
    // ресепшен
    const desk = box(6, 1.1, 1.4, COLORS.accent); desk.position.set(0, 0.55, D / 2 - 4); g.add(desk);
    const recLabel = labelSprite('Ресепшен', { size: 22, scale: 0.8 }); recLabel.position.set(0, 2.4, D / 2 - 4); g.add(recLabel);
    // лифт у дальней стены
    const shaft = box(4.2, H1, 1.2, COLORS.wallDark); shaft.position.set(0, H1 / 2, -D / 2 + 0.6); g.add(shaft);
    const doors = box(3, 3.2, 0.1, mat(0xd4d4d8, { metalness: 0.6, roughness: 0.3 })); doors.position.set(0, 1.6, -D / 2 + 1.25); g.add(doors);
    const liftLabel = labelSprite('Лифт на этажи', { size: 22, scale: 0.8 }); liftLabel.position.set(0, 4.0, -D / 2 + 1.6); g.add(liftLabel);
    // уют лобби: диваны и растения
    for (const sx of [-1, 1]) {
      const sofa = box(4, 0.9, 1.6, 0x64748b); sofa.position.set(sx * 9, 0.45, -2); g.add(sofa);
      const pot = box(0.8, 0.8, 0.8, 0xa1a1aa); pot.position.set(sx * 12.5, 0.4, -D / 2 + 1.5); g.add(pot);
      const plant = new THREE.Mesh(new THREE.IcosahedronGeometry(0.9, 0), mat(COLORS.leaf, { flatShading: true })); plant.position.set(sx * 12.5, 1.5, -D / 2 + 1.5); g.add(plant);
    }
    // Этажи: занятые вкладками светятся и подписаны, свободные «сдаются в аренду»
    let upper = null;
    const rentTex = (() => {
      const c = document.createElement('canvas'); c.width = 512; c.height = 96;
      const ctx = c.getContext('2d');
      ctx.fillStyle = '#fef3c7'; ctx.fillRect(0, 0, 512, 96);
      ctx.fillStyle = '#92400e'; ctx.font = '600 40px Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle';
      ctx.fillText('Сдаётся в аренду', 24, 50);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; return t;
    })();
    const rentMat = new THREE.MeshBasicMaterial({ map: rentTex });
    const darkWin = mat(0x52525b);
    let floorWins = [];
    setFloors = (list) => {
      if (upper) { g.remove(upper); upper.traverse((o) => { if (o.geometry) o.geometry.dispose(); }); }
      for (const w of floorWins) { const i = windows.indexOf(w); if (i >= 0) windows.splice(i, 1); }
      floorWins = [];
      upper = new THREE.Group();
      const n = list.length;
      const H = n * FH;
      const body = box(W, H, D, 0x27272a); body.position.y = H1 + H / 2; upper.add(body);
      list.forEach((fl, i) => {
        const fy = H1 + i * FH + FH / 2;
        for (let fx = -W / 2 + 2; fx <= W / 2 - 2; fx += 3) {
          if (!fl.taken && fx > -W / 2 + 2 && fx < -W / 2 + 12) continue; // место таблички
          const win = box(2, 1.6, 0.2, fl.taken ? mat(COLORS.glass, { emissive: 0xfff3c4, emissiveIntensity: 0 }) : darkWin);
          win.position.set(fx, fy, D / 2 + 0.05); upper.add(win);
          if (fl.taken) { windows.push(win); floorWins.push(win); }
        }
        if (!fl.taken) {
          const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 1.7), rentMat);
          sign.position.set(-W / 2 + 6.5, fy, D / 2 + 0.2); upper.add(sign);
        }
      });
      const crown = box(W + 0.4, 1.2, D + 0.4, COLORS.accent); crown.position.y = H1 + H + 0.6; upper.add(crown);
      const logo = labelSprite('Blocko City', { size: 44, color: '#ffffff', bg: 'rgba(37,99,235,0.97)', scale: 1.4 });
      logo.position.set(0, H1 + H + 4, 0); upper.add(logo);
      g.add(upper);
    };
    setFloors(Array.from({ length: 8 }, () => ({ name: null, taken: false })));
    g.position.set(x, 0, z);
    scene.add(g);
    // стены с проёмом входа
    wall(x, z - D / 2, W, 0.6); wall(x - W / 2, z, 0.6, D); wall(x + W / 2, z, 0.6, D);
    wall(x - (W / 4 + 1.25), z + D / 2, W / 2 - 2.5, 0.6); wall(x + (W / 4 + 1.25), z + D / 2, W / 2 - 2.5, 0.6);
    wall(x, z + D / 2 - 4, 6, 1.4);
    wall(x, z - D / 2 + 0.6, 4.2, 1.2);
    wall(x - 9, z - 2, 4, 1.6); wall(x + 9, z - 2, 4, 1.6);
    places.office = {
      type: 'office', name: 'Бизнес-центр «Blocko City»', x, z, door: { x, z: z + D / 2 + 2.5 }, reception: { x, z: z + D / 2 - 2 },
      elevator: { x, z: z - D / 2 + 2.6 }, group: g,
      inside: (p) => Math.abs(p.x - x) < W / 2 && Math.abs(p.z - z) < D / 2,
      // Из любой точки лобби к двери: по проходу мимо диванов и ресепшена
      exit: (p) => [{ x: p.x, z: p.z }, { x: x - 5, z: p.z }, { x: x - 5, z: z + D / 2 - 2 }, { x, z: z + D / 2 - 2 }, { x, z: z + D / 2 + 2.5 }],
    };
  }

  // Участки (без дома — газон с колышками)
  const lotMeshes = new Map();
  for (const lot of LOTS) {
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), mat(0xc7e6c8));
    pad.rotation.x = -Math.PI / 2; pad.position.set(lot.x, 0.04, lot.z); pad.receiveShadow = true;
    scene.add(pad);
  }

  /** Дом на участке: домик, дом или коттедж */
  function placeHouse(lot, kind, ownerName) {
    const key = `${lot.x},${lot.z}`;
    if (lotMeshes.has(key)) scene.remove(lotMeshes.get(key));
    if (!kind) return;
    const size = { hut: [6, 3.5, 6], house: [9, 5, 8], cottage: [11, 8, 10] }[kind] || [6, 3.5, 6];
    const g = new THREE.Group();
    const body = box(size[0], size[1], size[2], 0xfafafa); body.position.y = size[1] / 2; g.add(body);
    const roof = new THREE.Mesh(new THREE.ConeGeometry(Math.max(size[0], size[2]) * 0.78, 3, 4), mat(COLORS.roof));
    roof.rotation.y = Math.PI / 4; roof.position.y = size[1] + 1.5; roof.castShadow = true; g.add(roof);
    const win = box(1.6, 1.2, 0.2, mat(COLORS.glass, { emissive: 0xfff3c4, emissiveIntensity: 0 })); win.position.set(0, size[1] / 2, size[2] / 2 + 0.1); g.add(win); windows.push(win);
    if (ownerName) { const l = labelSprite(ownerName, { size: 22, scale: 0.7 }); l.position.y = size[1] + 4; g.add(l); }
    g.position.set(lot.x, 0, lot.z);
    scene.add(g);
    lotMeshes.set(key, g);
    walls.push({ x1: lot.x - size[0] / 2, z1: lot.z - size[2] / 2, x2: lot.x + size[0] / 2, z2: lot.z + size[2] / 2, house: key });
  }

  return { walls, places, desks, animated, windows, placeHouse, setFloors };
}

// ---------- машины, велосипеды, люди ----------
export function makeCar(color = 0x3b82f6) {
  const g = new THREE.Group();
  const body = box(2, 0.9, 4, color); body.position.y = 0.75; g.add(body);
  const cab = box(1.7, 0.8, 2, mat(0xdbeafe, { roughness: 0.2 })); cab.position.set(0, 1.55, -0.2); g.add(cab);
  const wheelGeo = new THREE.CylinderGeometry(0.42, 0.42, 0.3, 10);
  const wheelMat = mat(0x18181b);
  for (const [wx, wz] of [[-1, -1.3], [1, -1.3], [-1, 1.3], [1, 1.3]]) {
    const w = new THREE.Mesh(wheelGeo, wheelMat); w.rotation.z = Math.PI / 2; w.position.set(wx, 0.42, wz); g.add(w);
  }
  const lights = [];
  for (const sx of [-0.7, 0.7]) {
    const l = new THREE.Mesh(new THREE.BoxGeometry(0.4, 0.25, 0.1), new THREE.MeshBasicMaterial({ color: 0xf59e0b }));
    l.position.set(sx, 0.9, -2.02); l.visible = false; g.add(l); lights.push(l);
    const l2 = l.clone(); l2.position.z = 2.02; g.add(l2); lights.push(l2);
  }
  g.userData.hazard = lights;
  return g;
}

export function makeBike() {
  const g = new THREE.Group();
  const wheelGeo = new THREE.TorusGeometry(0.42, 0.06, 6, 16);
  const m = mat(0x18181b);
  for (const z of [-0.65, 0.65]) { const w = new THREE.Mesh(wheelGeo, m); w.rotation.y = Math.PI / 2; w.position.set(0, 0.45, z); g.add(w); }
  const frame = box(0.08, 0.08, 1.3, 0x22c55e); frame.position.y = 0.8; g.add(frame);
  return g;
}

const skinMat = mat(0xf1c9a5);
export function makePerson(id, name) {
  const g = new THREE.Group();
  const col = colorOf(id || 'x');
  const body = new THREE.Mesh(new THREE.CapsuleGeometry(0.45, 0.9, 4, 8), mat(col));
  body.position.y = 1.0; body.castShadow = true; g.add(body);
  const head = new THREE.Mesh(new THREE.SphereGeometry(0.38, 12, 10), skinMat); head.position.y = 2.05; head.castShadow = true; g.add(head);
  const legGeo = new THREE.BoxGeometry(0.22, 0.6, 0.22);
  const legMat = mat(0x3f3f46);
  const legs = [-0.18, 0.18].map((lx) => { const l = new THREE.Mesh(legGeo, legMat); l.position.set(lx, 0.3, 0); g.add(l); return l; });
  g.userData.legs = legs;
  if (name) setPersonName(g, name);
  return g;
}

export function setPersonName(g, name) {
  if (g.userData.label) g.remove(g.userData.label);
  const l = labelSprite(name, { size: 24, scale: 0.6 });
  l.position.y = 3.0;
  g.add(l);
  g.userData.label = l;
}

/** Шаг походки: ноги двигаются, пока человек идёт */
export function animateWalk(g, t, moving) {
  const legs = g.userData.legs;
  if (!legs) return;
  const a = moving ? Math.sin(t * 10) * 0.5 : 0;
  legs[0].rotation.x = a; legs[1].rotation.x = -a;
}

// ---------- GPS по дорогам ----------
const nearestRoad = (v) => Math.max(0, Math.min(N, Math.round((v + HALF) / CELL)));

/** Маршрут с учётом офиса: из офиса сначала к двери, к столу — через дверь */
export function routeIn(world, from, to) {
  const o = world.places.office;
  const pre = o.inside(from) ? o.exit(from) : [];
  const post = o.inside(to) ? o.exit(to).reverse() : [];
  const a = pre.length ? pre[pre.length - 1] : from;
  const b = post.length ? post[0] : to;
  const mid = o.inside(from) && o.inside(to) ? [] : route(a, b);
  if (o.inside(from) && o.inside(to)) return [...pre, ...post];
  return [...pre, ...mid, ...post].filter((p, i, arr) => i === 0 || Math.hypot(p.x - arr[i - 1].x, p.z - arr[i - 1].z) > 0.5);
}

/** Маршрут по дорогам: от точки к ближайшему перекрёстку, по дорогам, к двери */
export function route(from, to) {
  const a = { x: roadX(nearestRoad(from.x)), z: roadX(nearestRoad(from.z)) };
  const b = { x: roadX(nearestRoad(to.x)), z: roadX(nearestRoad(to.z)) };
  const pts = [{ x: from.x, z: from.z }];
  // выйти на ближайшую дорогу (по короткой оси)
  if (Math.abs(from.x - a.x) < Math.abs(from.z - a.z)) pts.push({ x: a.x, z: from.z }); else pts.push({ x: from.x, z: a.z });
  pts.push(a, { x: b.x, z: a.z }, b);
  if (Math.abs(to.x - b.x) < Math.abs(to.z - b.z)) pts.push({ x: b.x, z: to.z }); else pts.push({ x: to.x, z: b.z });
  pts.push({ x: to.x, z: to.z });
  return pts.filter((p, i) => i === 0 || Math.hypot(p.x - pts[i - 1].x, p.z - pts[i - 1].z) > 0.5);
}

/** Фоновый трафик: машины едут по кольцу и центральному кресту */
export function makeTraffic(scene, count = 8) {
  const loops = [];
  const outer = [[0, 0], [N, 0], [N, N], [0, N]].map(([i, k]) => ({ x: roadX(i), z: roadX(k) }));
  const mid = Math.floor(N / 2);
  const cross1 = [{ x: roadX(mid), z: roadX(0) }, { x: roadX(mid), z: roadX(N) }];
  const cross2 = [{ x: roadX(0), z: roadX(mid + 1) }, { x: roadX(N), z: roadX(mid + 1) }];
  const paths = [outer, cross1, cross2, outer.slice().reverse()];
  const palette = [0xef4444, 0x3b82f6, 0xf59e0b, 0x22c55e, 0xfafafa, 0x52525b, 0x6366f1, 0x0ea5e9];
  for (let i = 0; i < count; i++) {
    const car = makeCar(palette[i % palette.length]);
    car.scale.setScalar(0.9);
    scene.add(car);
    const path = paths[i % paths.length];
    const pts = path.length === 2 ? [path[0], path[1], path[0]] : [...path, path[0]];
    let len = 0;
    const segs = [];
    for (let s = 0; s < pts.length - 1; s++) { const l = Math.hypot(pts[s + 1].x - pts[s].x, pts[s + 1].z - pts[s].z); segs.push({ a: pts[s], b: pts[s + 1], l, at: len }); len += l; }
    loops.push({ car, segs, len, off: (i / count) * len, speed: 9 + (i % 3) * 2, lane: i % 2 ? 1.8 : -1.8 });
  }
  return function update(t) {
    for (const L of loops) {
      const d = (L.off + t * L.speed) % L.len;
      const s = L.segs.find((q) => d >= q.at && d < q.at + q.l) || L.segs[0];
      const k = (d - s.at) / s.l;
      const dx = s.b.x - s.a.x, dz = s.b.z - s.a.z;
      const ang = Math.atan2(dx, dz);
      const nx = Math.cos(ang) * L.lane, nz = -Math.sin(ang) * L.lane;
      L.car.position.set(s.a.x + dx * k + nx, 0, s.a.z + dz * k + nz);
      L.car.rotation.y = ang + Math.PI;
    }
  };
}
