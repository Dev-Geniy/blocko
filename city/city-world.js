// Мир Blocko City: дороги, тротуары, фонари, бизнес-центр, бизнесы, участки, деревья, фоновый трафик.
// Только картинка и геометрия (стены, двери, маршруты GPS). Логика игры — в city-app.js.
import { THREE, hashStr, colorOf, labelSprite, mat as sharedMat, block, surfaceTex } from './city-kit.js';
import { buildTower } from './city-tower.js';
import { makeHomes } from './city-homes.js';

export { THREE, hashStr, colorOf, labelSprite };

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

/** Участки домов: 4 на квартал; у каждого героя свой по его id */
export const LOTS = [];
for (const [j, k] of RESIDENTIAL) {
  const cx = blockCenter(j), cz = blockCenter(k);
  for (const [dx, dz] of [[-9, -9], [9, -9], [-9, 9], [9, 9]]) LOTS.push({ x: cx + dx, z: cz + dz });
}
export const lotOf = (uid) => LOTS[hashStr(uid) % LOTS.length];

const mat = (color, extra = {}) => sharedMat(color, extra);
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

  // Земля, кварталы с тротуарами, дороги с разметкой
  const ground = new THREE.Mesh(new THREE.PlaneGeometry(N * CELL + 200, N * CELL + 200), mat(COLORS.ground));
  ground.rotation.x = -Math.PI / 2; ground.receiveShadow = true;
  scene.add(ground);
  // uv — шаг повторения рисунка в метрах: длинная дорога не растягивает асфальт
  const flat = (w, d, m, x, y, z, uv = 0) => {
    const geo = new THREE.PlaneGeometry(w, d);
    if (uv) { const a = geo.attributes.uv; for (let i = 0; i < a.count; i++) a.setXY(i, (a.getX(i) * w) / uv, (a.getY(i) * d) / uv); }
    const p = new THREE.Mesh(geo, m); p.rotation.x = -Math.PI / 2; p.position.set(x, y, z); p.receiveShadow = true; scene.add(p); return p; };
  // Много одинаковых плоских деталей (разметка, переходы, бордюры) — одной моделью на материал: так быстрее
  const many = (m, list, h = 0) => {
    const geo = h ? new THREE.BoxGeometry(1, h, 1) : new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
    const im = new THREE.InstancedMesh(geo, m, list.length);
    const o = new THREE.Object3D();
    list.forEach(([w, d, x, y, z], n) => { o.position.set(x, y, z); o.scale.set(w, 1, d); o.updateMatrix(); im.setMatrixAt(n, o.matrix); });
    im.receiveShadow = true;
    scene.add(im);
  };
  // Плитка, трава и асфальт с лёгким рисунком: рисуются на холсте один раз
  const textured = (kind, rep, roughness) => new THREE.MeshStandardMaterial({ color: 0xffffff, roughness, metalness: 0, map: surfaceTex(kind, rep) });
  const walkMat = textured('tiles', BLOCK / 4, 0.95), curbMat = mat(0xa1a1aa), grassMat = textured('grass', (BLOCK - 5) / 6, 1);
  const walks = [], curbs = [], grass = [];
  for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
    const cx = blockCenter(j), cz = blockCenter(k);
    walks.push([BLOCK, BLOCK, cx, 0.035, cz]);
    for (const [w, d, ox, oz] of [[BLOCK, 0.25, 0, BLOCK / 2], [BLOCK, 0.25, 0, -BLOCK / 2], [0.25, BLOCK, BLOCK / 2, 0], [0.25, BLOCK, -BLOCK / 2, 0]]) curbs.push([w, d, cx + ox, 0.07, cz + oz]);
    if (!(j === PLACES.office.block[0] && k === PLACES.office.block[1])) grass.push([BLOCK - 5, BLOCK - 5, cx, 0.045, cz]);
  }
  many(walkMat, walks); many(curbMat, curbs, 0.14); many(grassMat, grass);
  const roadMat = textured('asphalt', 1, 0.92);
  const lineMat = new THREE.MeshBasicMaterial({ color: COLORS.line });
  const zebraMat = new THREE.MeshBasicMaterial({ color: 0xf4f4f5 });
  const lines = [], zebras = [];
  for (let i = 0; i <= N; i++) {
    for (const vertical of [true, false]) {
      flat(vertical ? ROAD : N * CELL + ROAD, vertical ? N * CELL + ROAD : ROAD, roadMat, vertical ? roadX(i) : 0, 0.03, vertical ? 0 : roadX(i), 5);
      for (let s = -HALF; s < HALF; s += 6) {
        const m = (((s + 3 + HALF) % CELL) + CELL) % CELL;
        if (m < 10 || m > CELL - 10) continue; // не на перекрёстке и не на переходе
        lines.push(vertical ? [0.3, 2.4, roadX(i), 0.05, s + 3] : [2.4, 0.3, s + 3, 0.05, roadX(i)]);
      }
    }
  }
  // пешеходные переходы у перекрёстков
  for (let i = 0; i <= N; i++) for (let k = 0; k <= N; k++) {
    for (const [ax, az, rot] of [[0, ROAD / 2 + 1.4, 0], [0, -ROAD / 2 - 1.4, 0], [ROAD / 2 + 1.4, 0, 1], [-ROAD / 2 - 1.4, 0, 1]]) {
      const x0 = roadX(i) + ax, z0 = roadX(k) + az;
      if (Math.abs(x0) > HALF + 1 || Math.abs(z0) > HALF + 1) continue;
      for (let st = -3; st <= 3; st += 1) zebras.push(rot ? [2.2, 0.5, x0, 0.05, z0 + st] : [0.5, 2.2, x0 + st, 0.05, z0]);
    }
  }
  many(lineMat, lines); many(zebraMat, zebras);
  // Граница города
  const edge = HALF + ROAD / 2;
  wall(0, -edge - 1, 2 * edge + 4, 2); wall(0, edge + 1, 2 * edge + 4, 2);
  wall(-edge - 1, 0, 2, 2 * edge + 4); wall(edge + 1, 0, 2, 2 * edge + 4);

  // Фонари вдоль дорог: одна модель на все, головы светятся ночью
  {
    const pts = [];
    for (let i = 0; i <= N; i++) for (let s = -HALF + 11; s < HALF; s += 22) for (const side of [-1, 1]) {
      const off = side * (ROAD / 2 + 0.8);
      // рука смотрит на дорогу: для вертикальной дороги θ = side·π/2, для горизонтальной 0 или π
      pts.push([roadX(i) + off, s, side * Math.PI / 2], [s, roadX(i) + off, side > 0 ? 0 : Math.PI]);
    }
    const poleGeo = new THREE.CylinderGeometry(0.07, 0.1, 4.6, 6); poleGeo.translate(0, 2.3, 0);
    const armGeo = new THREE.BoxGeometry(0.06, 0.06, 1.1); armGeo.translate(0, 4.55, -0.5);
    const headGeo = new THREE.BoxGeometry(0.3, 0.12, 0.5); headGeo.translate(0, 4.48, -1.0);
    const headMat = new THREE.MeshStandardMaterial({ color: 0xfef9c3, emissive: 0xfff1a8, emissiveIntensity: 0 });
    const poles = new THREE.InstancedMesh(poleGeo, mat(0x3f3f46), pts.length);
    const arms = new THREE.InstancedMesh(armGeo, mat(0x3f3f46), pts.length);
    const heads = new THREE.InstancedMesh(headGeo, headMat, pts.length);
    const o = new THREE.Object3D();
    pts.forEach(([px, pz, rot], n) => {
      o.position.set(px, 0, pz);
      o.rotation.y = rot;
      o.updateMatrix();
      poles.setMatrixAt(n, o.matrix); arms.setMatrixAt(n, o.matrix); heads.setMatrixAt(n, o.matrix);
    });
    poles.castShadow = true;
    scene.add(poles, arms, heads);
    windows.push({ material: headMat });
  }

  // Деревья: лиственные и ели, разного роста. Все деревья города — несколько моделей-«стаек» (InstancedMesh)
  {
    const trunkGeo = new THREE.CylinderGeometry(0.2, 0.32, 2, 7).translate(0, 1, 0);
    const leafGeo = new THREE.IcosahedronGeometry(1.5, 1);
    const pineGeo = new THREE.ConeGeometry(1.4, 2.6, 8);
    const leafMats = [mat(0x4ade80, { flatShading: true }), mat(0x22c55e, { flatShading: true }), mat(0x65a30d, { flatShading: true })];
    const pineMat = mat(0x166534, { flatShading: true });
    const parts = new Map(); // ключ → {geo, mat, list}
    const put = (key, geo, m, matrix) => { if (!parts.has(key)) parts.set(key, { geo, m, list: [] }); parts.get(key).list.push(matrix); };
    const o = new THREE.Object3D(), base = new THREE.Matrix4(), local = new THREE.Matrix4();
    const tree = (x, z, sc, kind) => {
      o.position.set(x, 0, z); o.rotation.set(0, sc * 7, 0); o.scale.setScalar(sc); o.updateMatrix(); base.copy(o.matrix);
      put('trunk', trunkGeo, mat(COLORS.trunk), base.clone());
      if (kind === 2) {
        for (let i = 0; i < 3; i++) { local.compose(new THREE.Vector3(0, 2.2 + i, 0), new THREE.Quaternion(), new THREE.Vector3().setScalar(1 - i * 0.25)); put('pine', pineGeo, pineMat, base.clone().multiply(local)); }
      } else {
        local.makeTranslation(0, 2.9, 0); put(`leaf${kind % 3}`, leafGeo, leafMats[kind % 3], base.clone().multiply(local));
        local.compose(new THREE.Vector3(0.7, 2.4, 0.3), new THREE.Quaternion(), new THREE.Vector3().setScalar(0.6)); put(`leaf${(kind + 1) % 3}`, leafGeo, leafMats[(kind + 1) % 3], base.clone().multiply(local));
      }
    };
    for (let j = 0; j < N; j++) for (let k = 0; k < N; k++) {
      if (j === PLACES.office.block[0] && k === PLACES.office.block[1]) continue; // на квартале бизнес-центра — площадь
      const cx = blockCenter(j), cz = blockCenter(k);
      for (const [dx, dz] of [[-16, -16], [16, -16], [-16, 16], [16, 16]]) {
        const h = hashStr(`${j}${k}${dx}${dz}`);
        tree(cx + dx, cz + dz, 0.8 + (h % 5) / 10, h % 3);
      }
    }
    for (const { geo, m, list } of parts.values()) {
      const im = new THREE.InstancedMesh(geo, m, list.length);
      list.forEach((mx, n) => im.setMatrixAt(n, mx));
      im.castShadow = true;
      scene.add(im);
    }
  }

  // Здание бизнеса: вход с юга (к дороге), рамы окон, козырёк над дверью, парапет, вывеска
  function building(type, name, { w = 20, d = 16, h = 8, color = COLORS.wall, accent = COLORS.accent, sign } = {}) {
    const [j, k] = PLACES[type].block;
    const x = blockCenter(j), z = blockCenter(k);
    const g = new THREE.Group();
    const body = box(w, h, d, color); body.position.y = h / 2; g.add(body);
    g.add(block(w + 0.2, 0.5, d + 0.2, mat(0x52525b), 0, 0, 0));
    const band = box(w + 0.3, 0.8, d + 0.3, accent); band.position.y = h - 0.4; g.add(band);
    for (const [pw, pd, px, pz] of [[w + 0.3, 0.25, 0, d / 2], [w + 0.3, 0.25, 0, -d / 2], [0.25, d + 0.3, w / 2, 0], [0.25, d + 0.3, -w / 2, 0]]) g.add(block(pw, 0.6, pd, accent, px, h, pz));
    g.add(block(2.4, 1.0, 1.8, mat(0xa1a1aa), w / 4, h, -d / 4));
    // вход: рама, стеклянные двери, козырёк, ступень
    const frameMat = mat(COLORS.wallDark);
    g.add(block(3.6, 3.5, 0.25, frameMat, 0, 0, d / 2 + 0.05));
    const doorGlass = mat(COLORS.glass, { emissive: 0xfff3c4, emissiveIntensity: 0, roughness: 0.1, metalness: 0.2 });
    for (const sx of [-1, 1]) g.add(block(1.45, 3.0, 0.1, doorGlass, sx * 0.76, 0.12, d / 2 + 0.2));
    g.add(block(0.06, 0.6, 0.06, mat(0xd4d4d8, { metalness: 0.8, roughness: 0.3 }), -0.12, 1.3, d / 2 + 0.28));
    g.add(block(0.06, 0.6, 0.06, mat(0xd4d4d8, { metalness: 0.8, roughness: 0.3 }), 0.12, 1.3, d / 2 + 0.28));
    const awning = box(5, 0.18, 2.2, accent); awning.position.set(0, 3.9, d / 2 + 1.1); awning.rotation.x = -0.12; g.add(awning);
    g.add(block(4.2, 0.15, 1.2, mat(0xa8a29e), 0, 0, d / 2 + 0.7));
    // окна с рамами и подоконниками: два ряда, если здание высокое
    const winMat = mat(COLORS.glass, { emissive: 0xfff3c4, emissiveIntensity: 0, roughness: 0.15 });
    const rows = h >= 7 ? [h * 0.32, h * 0.66] : [h * 0.45];
    for (const wy of rows) {
      for (let i = -w / 2 + 3; i <= w / 2 - 3; i += 4) {
        if (Math.abs(i) < 3 && wy < 4) continue;
        const win = box(2, 1.6, 0.12, winMat); win.position.set(i, wy, d / 2 + 0.06); g.add(win);
        g.add(block(2.3, 0.12, 0.3, frameMat, i, wy - 0.86, d / 2 + 0.12));
        g.add(block(2.2, 0.08, 0.16, frameMat, i, wy + 0.8, d / 2 + 0.08));
        for (const s2 of [-1, 1]) g.add(block(0.08, 1.6, 0.16, frameMat, i + s2 * 1.05, wy - 0.8, d / 2 + 0.08));
      }
      for (let i = -d / 2 + 3; i <= d / 2 - 3; i += 4) for (const sx of [-1, 1]) {
        const win = box(0.12, 1.6, 2, winMat); win.position.set(sx * (w / 2 + 0.06), wy, i); g.add(win);
      }
    }
    windows.push({ material: winMat }, { material: doorGlass });
    const label = labelSprite(sign || name, { size: 30, color: '#ffffff', bg: 'rgba(37,99,235,0.95)' });
    label.position.set(0, h + 2.4, 0); g.add(label);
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

  // Бизнес-центр «Blocko City»: полностью стеклянная башня (city-tower.js): лобби с ресепшеном, лифт, этажи-офисы
  const desks = []; // столы на этажах (city-rooms.js)
  const [oj, ok] = PLACES.office.block;
  const tower = buildTower(scene, { x: blockCenter(oj), z: blockCenter(ok), walls, windows });
  places.office = Object.assign(tower, { type: 'office', name: PLACES.office.name });
  const setFloors = tower.setFloors;
  setFloors(Array.from({ length: 8 }, () => ({ name: null, taken: false })));

  // Участки (без дома — газон с колышками)
  for (const lot of LOTS) {
    const pad = new THREE.Mesh(new THREE.PlaneGeometry(14, 14), mat(0xc7e6c8));
    pad.rotation.x = -Math.PI / 2; pad.position.set(lot.x, 0.04, lot.z); pad.receiveShadow = true;
    scene.add(pad);
  }

  /** Дома с комнатами, мебелью и срезом крыши (city-homes.js) */
  const homes = makeHomes(scene, { walls, windows });
  const placeHouse = (lot, kind, ownerName) => homes.place(lot, kind, ownerName);

  return { walls, places, desks, animated, windows, placeHouse, setFloors, tower, homes };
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

const BIKE = {
  tyre: new THREE.TorusGeometry(0.4, 0.055, 8, 24), hub: new THREE.CylinderGeometry(0.06, 0.06, 0.1, 10),
  spokes: new THREE.CylinderGeometry(0.008, 0.008, 0.78, 4), tube: new THREE.CylinderGeometry(0.035, 0.035, 1, 8),
  saddle: new THREE.CapsuleGeometry(0.07, 0.16, 4, 8), grip: new THREE.CapsuleGeometry(0.03, 0.12, 4, 8),
};
/** Городской велосипед: колёса со спицами, рама, седло, руль с ручками, корзинка */
export function makeBike() {
  const g = new THREE.Group();
  const dark = mat(0x18181b, { roughness: 0.6 }), frame = mat(0x22c55e, { metalness: 0.3, roughness: 0.35 }), chrome = mat(0xd4d4d8, { metalness: 0.8, roughness: 0.25 });
  const add = (geo, m, x, y, z, rx = 0, ry = 0, rz = 0, sy = 1) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.rotation.set(rx, ry, rz); o.scale.y = sy; o.castShadow = true; g.add(o); return o; };
  for (const z of [-0.62, 0.62]) {
    add(BIKE.tyre, dark, 0, 0.45, z, 0, Math.PI / 2);
    add(BIKE.hub, chrome, 0, 0.45, z, 0, 0, Math.PI / 2);
    for (let i = 0; i < 4; i++) add(BIKE.spokes, chrome, 0, 0.45, z, (i * Math.PI) / 4);
  }
  // труба между двумя точками рамы (y, z)
  const tube = (y1, z1, y2, z2, m = frame) => add(BIKE.tube, m, 0, (y1 + y2) / 2, (z1 + z2) / 2, Math.atan2(z2 - z1, y2 - y1), 0, 0, Math.hypot(y2 - y1, z2 - z1));
  tube(0.45, -0.1, 0.92, 0.42); tube(0.45, -0.1, 0.86, -0.28); tube(0.86, -0.28, 0.9, 0.38);
  tube(0.45, -0.1, 0.45, -0.62); tube(0.86, -0.28, 0.45, -0.62);
  tube(0.45, 0.62, 1.12, 0.46, chrome);
  add(BIKE.saddle, dark, 0, 0.92, -0.3, Math.PI / 2);
  add(BIKE.tube, chrome, 0, 1.13, 0.46, 0, 0, Math.PI / 2, 0.56);
  for (const sx of [-1, 1]) add(BIKE.grip, dark, sx * 0.3, 1.13, 0.46, 0, 0, Math.PI / 2);
  const basket = new THREE.Mesh(new THREE.BoxGeometry(0.34, 0.2, 0.26), mat(0xb45309, { roughness: 0.9 })); basket.position.set(0, 0.98, 0.72); g.add(basket);
  for (const sx of [-1, 1]) add(BIKE.tube, chrome, sx * 0.08, 0.32, -0.1, 0, 0, Math.PI / 2, 0.14); // педали
  return g;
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
