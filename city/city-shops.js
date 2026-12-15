// Бизнесы Blocko City с интерьерами: ресторан, кофейня, автосалон, стройфирма, прокат и магазин заправки.
// В каждый можно зайти: дверь открыта, внутри зал с мебелью, стойка и сотрудник за ней.
// Когда герой внутри, крыша и верх стен срезаются плоскостью — зал видно сверху и с любого ракурса.
// Покупки делаются у стойки (точка counter), снаружи у двери — только вход.
import { THREE, mat, clipMat, box, block, labelSprite, textPlane } from './city-kit.js';
import * as F from './city-furniture.js';
import { makePerson, animatePerson } from './city-person.js';

const T = 0.3; // толщина стен
const DOOR_W = 3, DOOR_H = 3.5;
const CUT = 3.6; // высота среза над полом, когда герой внутри

const C = {
  frame: 0x27272a, glass: 0x93c5fd, steel: 0xa1a1aa, chrome: 0xd4d4d8, wood: 0xb08968, woodDark: 0x6b4f3a, white: 0xfafafa,
  dark: 0x18181b, warm: 0xfff3c4,
};

// ---------- предметы интерьера: стоят на полу, лицом к +z, в userData.size — место для столкновений ----------
function item(w, d, ...parts) {
  const g = new THREE.Group();
  for (const p of parts) g.add(p);
  g.userData.size = [w, d];
  return g;
}
/** Стойка продавца: корпус цвета бизнеса и светлая столешница */
function counter(w, color, top = 0xf5f5f4) {
  return item(w, 0.9,
    block(w, 1.05, 0.8, mat(color, { roughness: 0.5 })),
    block(w + 0.1, 0.06, 0.95, mat(top, { roughness: 0.3 }), 0, 1.05, 0),
    block(w - 0.2, 0.04, 0.02, mat(0xffffff, { emissive: 0xffffff, emissiveIntensity: 0.25 }), 0, 0.2, 0.41));
}
/** Касса на стойке */
const register = () => item(0, 0,
  block(0.45, 0.12, 0.35, mat(C.dark), 0, 0, 0),
  block(0.4, 0.28, 0.04, mat(0x0f172a, { emissive: 0x22c55e, emissiveIntensity: 0.35 }), 0, 0.12, -0.08));
/** Стеллаж с товаром: полки и коробки разных цветов */
function shelf(w, colors, h = 2.2) {
  const parts = [block(w, h, 0.05, mat(C.white), 0, 0, -0.27)];
  for (const sx of [-1, 1]) parts.push(block(0.05, h, 0.6, mat(C.steel), sx * (w / 2 - 0.03), 0, 0));
  const rows = Math.round(h / 0.55);
  for (let r = 0; r < rows; r++) {
    const y = 0.1 + r * (h - 0.2) / rows;
    parts.push(block(w - 0.06, 0.04, 0.58, mat(C.white), 0, y, 0));
    let x = -w / 2 + 0.15;
    let n = r * 3;
    while (x < w / 2 - 0.3) {
      const bw = 0.22 + ((n * 7) % 5) * 0.06, bh = 0.2 + ((n * 5) % 4) * 0.06;
      parts.push(block(bw, bh, 0.4, mat(colors[n % colors.length], { roughness: 0.6 }), x + bw / 2, y + 0.04, 0.02));
      x += bw + 0.06; n++;
    }
  }
  return item(w, 0.6, ...parts);
}
/** Холодильник с напитками: стеклянная дверь, бутылки, подсветка */
function drinksFridge(w = 1.2) {
  const parts = [block(w, 2.1, 0.7, mat(0xe4e4e7))];
  for (let r = 0; r < 4; r++) for (let i = 0; i < 5; i++) {
    const b = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 0.3, 8), mat([0xef4444, 0x22c55e, 0x3b82f6, 0xf59e0b][(r + i) % 4], { roughness: 0.3 }));
    b.position.set(-w / 2 + 0.2 + i * (w - 0.4) / 4, 0.4 + r * 0.45, 0.15); parts.push(b);
  }
  parts.push(block(w - 0.1, 1.9, 0.03, mat(0xbfdbfe, { transparent: true, opacity: 0.35, roughness: 0.05, emissive: 0xe0f2fe, emissiveIntensity: 0.2 }), 0, 0.1, 0.36));
  return item(w, 0.75, ...parts);
}
/** Кофемашина */
const coffeeMachine = () => item(0, 0,
  block(0.7, 0.55, 0.45, mat(0x3f3f46, { metalness: 0.5, roughness: 0.3 })),
  block(0.5, 0.06, 0.3, mat(C.chrome, { metalness: 0.8, roughness: 0.2 }), 0, 0.12, 0.2),
  block(0.08, 0.1, 0.08, mat(C.white), -0.12, 0.2, 0.25), block(0.08, 0.1, 0.08, mat(C.white), 0.12, 0.2, 0.25));
/** Витрина с выпечкой */
function pastryCase(w = 1.6) {
  const parts = [block(w, 0.9, 0.7, mat(0xf5f5f4)), block(w, 0.45, 0.65, mat(0xbfdbfe, { transparent: true, opacity: 0.35, roughness: 0.05 }), 0, 0.9, 0)];
  for (let i = 0; i < 5; i++) parts.push(block(0.18, 0.12, 0.18, mat([0xd97706, 0xfbbf24, 0x92400e, 0xfde68a][i % 4], { roughness: 0.9 }), -w / 2 + 0.25 + i * (w - 0.5) / 4, 0.92, 0.05));
  return item(w, 0.7, ...parts);
}
/** Подиум для машины */
function podium(r = 2.6) {
  const base = new THREE.Mesh(new THREE.CylinderGeometry(r, r, 0.18, 32), mat(0xf4f4f5, { roughness: 0.2, metalness: 0.1 }));
  base.position.y = 0.09; base.receiveShadow = true;
  const ring = new THREE.Mesh(new THREE.TorusGeometry(r, 0.04, 6, 40), mat(0x6366f1, { emissive: 0x6366f1, emissiveIntensity: 0.6 }));
  ring.rotation.x = Math.PI / 2; ring.position.y = 0.18;
  return item(r * 2, r * 2, base, ring);
}
/** Поддон с кирпичами, мешки, банки краски */
function pallet() {
  const parts = [block(1.2, 0.14, 1.0, mat(0xc8a27a))];
  for (let i = 0; i < 3; i++) for (let j = 0; j < 4; j++) parts.push(block(0.36, 0.18, 0.22, mat(0xb45309, { roughness: 0.95 }), -0.4 + i * 0.4, 0.15 + (j % 2) * 0.2 + Math.floor(j / 2) * 0.4, -0.25 + ((i + j) % 2) * 0.5));
  return item(1.2, 1.0, ...parts);
}
function paintCans() {
  const parts = [];
  [0xef4444, 0x3b82f6, 0xf59e0b, 0x22c55e, 0xfafafa].forEach((c, i) => {
    const can = new THREE.Mesh(new THREE.CylinderGeometry(0.17, 0.17, 0.32, 14), mat(c, { roughness: 0.4 }));
    can.position.set(-0.6 + (i % 3) * 0.4, 0.16 + Math.floor(i / 3) * 0.33, (i % 2) * 0.05); can.castShadow = true; parts.push(can);
  });
  return item(1.3, 0.45, ...parts);
}
/** Макет дома на столе у стройфирмы */
function houseModel() {
  const t = F.table(1.4, 0.9);
  t.add(block(0.8, 0.4, 0.6, mat(0xfafaf9), 0, 0.8, 0));
  const roof = new THREE.Mesh(new THREE.ConeGeometry(0.62, 0.35, 4), mat(0x7c2d12)); roof.rotation.y = Math.PI / 4; roof.position.y = 1.38; roof.scale.z = 0.8; t.add(roof);
  t.add(block(1.3, 0.02, 0.8, mat(0x86efac), 0, 0.78, 0));
  return t;
}
/** Стойка для велосипедов */
const bikeRack = (len) => item(1.4, len, block(0.08, 0.06, len, mat(C.chrome, { metalness: 0.8 }), 0, 0.5, 0), block(0.06, 0.5, 0.06, mat(C.steel), 0, 0, -len / 2 + 0.1), block(0.06, 0.5, 0.06, mat(C.steel), 0, 0, len / 2 - 0.1));
/** Подвесной светильник: провод уходит в потолок (срезается вместе с крышей) */
function pendant(lampMat, h) {
  return item(0, 0,
    block(0.02, h - 2.7, 0.02, mat(C.dark), 0, 2.7, 0),
    new THREE.Mesh(new THREE.ConeGeometry(0.35, 0.3, 16, 1, true), mat(0x27272a, { side: THREE.DoubleSide })).translateY(2.85),
    new THREE.Mesh(new THREE.SphereGeometry(0.13, 12, 8), lampMat).translateY(2.72));
}

// ---------- что стоит внутри каждого бизнеса ----------
// Координаты от центра здания; дверь — по +z. По оси x от двери до стойки — свободный проход.
const LOOKS = {
  restaurant: [1, 8, 0, 5, 10, 2, 1, 0], cafe: [2, 4, 3, 7, 3, 4, 0, 0], carDealer: [0, 9, 1, 4, 11, 2, 1, 5],
  builder: [3, 1, 1, 7, 7, 3, 2, 3], bikes: [4, 10, 2, 0, 4, 1, 3, 2], fuel: [1, 5, 4, 7, 8, 0, 0, 0],
};
const INTERIOR = {
  restaurant: {
    floor: 0x8b6b4f, wall: 0xfaf7f2, counterW: 5, counterColor: 0x1e3a8a,
    menu: 'Меню: обед · ужин', lamps: [[-6.5, -1.5], [6.5, -1.5], [-6.5, 3.5], [6.5, 3.5]],
    items: (w, d) => [
      [F.dining(4), -6.5, -1.5], [F.dining(4), 6.5, -1.5], [F.dining(4), -6.5, 3.5], [F.dining(4), 6.5, 3.5],
      [F.dining(2), -3.6, 5.8, Math.PI / 2], [F.dining(2), 3.6, 5.8, Math.PI / 2],
      [F.kitchen(3.4), -6.5, -d / 2 + 0.65], [F.kitchen(3.4), 6.5, -d / 2 + 0.65], [F.fridge(), -9.6, -d / 2 + 0.7],
      [F.plant(1.6), -w / 2 + 0.8, d / 2 - 0.8], [F.plant(1.6), w / 2 - 0.8, d / 2 - 0.8], [F.plant(1.3), w / 2 - 0.8, -d / 2 + 2.2],
      [F.rug(3.2, 5, 0x7f1d1d), 0, 3.2, 0, false],
    ],
  },
  cafe: {
    floor: 0xd6b892, wall: 0xfdf8f1, counterW: 4.2, counterColor: 0x6b4f3a,
    menu: 'Кофе · выпечка', lamps: [[-4.4, 0], [4.4, 0], [-4.4, 3]],
    items: (w, d) => [
      [F.dining(2), -4.4, -0.2, Math.PI / 2], [F.dining(2), 4.4, -0.2, Math.PI / 2], [F.dining(2), -4.4, 3, Math.PI / 2],
      [F.armchair(0x0f766e), 4.6, 3.2, -Math.PI / 2], [F.coffeeTable(0.7, 0.6), 3.3, 3.2],
      [pastryCase(1.6), -3.4, -d / 2 + 2.1], [F.bookshelf(1.2), w / 2 - 0.5, -d / 2 + 1.6, -Math.PI / 2],
      [F.plant(1.3), -w / 2 + 0.7, d / 2 - 0.7], [F.plant(1.1), w / 2 - 0.7, d / 2 - 0.7],
      [F.rug(2.4, 2.2, 0xc7a17a), 4, 3.2, 0, false],
    ],
    onCounter: (cz) => [[coffeeMachine(), -1.2, cz], [register(), 1.3, cz]],
  },
  carDealer: {
    floor: 0xe7e5e4, wall: 0xffffff, counterW: 4, counterColor: 0x4f46e5,
    menu: 'Автосалон Blocko', lamps: [],
    items: (w, d, mk) => [
      [podium(2.6), -8, -1.2, 0, true, mk.car(0x6366f1, 0.6)], [podium(2.6), 8, -1.2, 0, true, mk.car(0xef4444, -0.6)],
      [podium(2.6), -8, 4.4, 0, true, mk.car(0xfafafa, 0.9)], [podium(2.6), 8, 4.4, 0, true, mk.car(0x18181b, -0.9)],
      [F.sofa(0x475569, 2.2), -w / 2 + 1, -d / 2 + 2.6, Math.PI / 2], [F.coffeeTable(1, 0.6), -w / 2 + 2.4, -d / 2 + 2.6, Math.PI / 2],
      [F.plant(1.6), w / 2 - 0.8, -d / 2 + 0.8], [F.plant(1.6), -w / 2 + 0.8, d / 2 - 0.8], [F.plant(1.6), w / 2 - 0.8, d / 2 - 0.8],
    ],
    onCounter: (cz) => [[register(), 1.2, cz]],
  },
  builder: {
    floor: 0xd6d3d1, wall: 0xfefce8, counterW: 4.4, counterColor: 0xf59e0b,
    menu: 'Участки · дома под ключ', lamps: [[-5, 1], [5, 1]],
    items: (w, d) => [
      [shelf(3, [0xb45309, 0x78716c, 0xf59e0b, 0x57534e]), -w / 2 + 0.4, -1.5, Math.PI / 2], [shelf(3, [0x3b82f6, 0xa8a29e, 0xef4444]), -w / 2 + 0.4, 2.2, Math.PI / 2],
      [pallet(), w / 2 - 1.2, 3.6], [pallet(), w / 2 - 1.2, 1.8], [paintCans(), w / 2 - 1.2, -0.4, -Math.PI / 2],
      [houseModel(), -4.6, 4.4], [F.workDesk(1.4), 5.2, -d / 2 + 1, 0], [F.plant(1.4), -w / 2 + 0.7, d / 2 - 0.7],
    ],
    onCounter: (cz) => [[register(), 1.3, cz]],
  },
  bikes: {
    floor: 0x9ca3af, wall: 0xf0fdf4, counterW: 3.6, counterColor: 0x16a34a,
    menu: 'Прокат: 1 день', lamps: [],
    items: (w, d, mk) => [
      [bikeRack(5), -w / 2 + 1.6, 0.6, 0, true, mk.bikes(5)], [bikeRack(5), w / 2 - 1.6, 0.6, 0, true, mk.bikes(5)],
      [shelf(2, [0x22c55e, 0x0ea5e9, 0xfacc15]), w / 2 - 0.4, -d / 2 + 1.6, -Math.PI / 2], [F.plant(1.2), -w / 2 + 0.7, -d / 2 + 0.7],
    ],
    onCounter: (cz) => [[register(), 1, cz]],
  },
  fuel: {
    floor: 0xe5e7eb, wall: 0xffffff, counterW: 3, counterColor: 0xdc2626,
    menu: 'Магазин заправки', lamps: [],
    items: (w, d) => [
      [shelf(2.4, [0xef4444, 0xfacc15, 0x3b82f6, 0x22c55e, 0xf97316]), -w / 2 + 0.4, 0.4, Math.PI / 2],
      [shelf(2.4, [0x8b5cf6, 0xec4899, 0x14b8a6, 0xf59e0b]), w / 2 - 0.4, 0.4, -Math.PI / 2],
      [drinksFridge(1.2), -w / 2 + 1, -d / 2 + 0.75], [drinksFridge(1.2), w / 2 - 1, -d / 2 + 0.75],
    ],
    onCounter: (cz) => [[coffeeMachine(), -0.8, cz], [register(), 0.8, cz]],
  },
};

/**
 * Здание бизнеса с залом внутри. Вход с +z.
 * Возвращает место: { type, name, x, z, w, d, door, counter, inside(p), exit(p), setCut(on), group, cut }.
 */
export function buildShop(scene, { type, name, x, z, w, d, h, color, accent, sign, walls, windows, animated, makers }) {
  const plan = INTERIOR[type];
  const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);
  const cm = (c, extra) => clipMat(plane, c, extra);
  const M = {
    wall: cm(color), inner: cm(plan.wall), accent: cm(accent), dark: cm(0x52525b), frame: cm(C.frame), roof: cm(0xa1a1aa),
    win: cm(C.glass, { emissive: C.warm, emissiveIntensity: 0, roughness: 0.15 }),
  };
  const g = new THREE.Group(); g.position.set(x, 0, z);
  const rect = (cx, cz, rw, rd, cam = true) => walls.push({ x1: x + cx - rw / 2, z1: z + cz - rd / 2, x2: x + cx + rw / 2, z2: z + cz + rd / 2, lv: 0, cam, shop: type });

  // стены: снаружи цвет бизнеса, внутри светлая отделка (тонкий слой)
  const wallPiece = (cx, cz, ww, dd, y0, hh) => {
    g.add(block(ww, hh, dd, M.wall, cx, y0, cz));
    const inX = Math.abs(cx) > 0.01 && dd > ww ? -Math.sign(cx) * (T / 2 + 0.01) : 0;
    const inZ = Math.abs(cz) > 0.01 && ww >= dd ? -Math.sign(cz) * (T / 2 + 0.01) : 0;
    g.add(block(dd > ww ? 0.02 : ww - 0.02, hh, dd > ww ? dd - 0.02 : 0.02, M.inner, cx + inX, y0, cz + inZ, { cast: false }));
  };
  const sideL = (w - DOOR_W) / 2;
  wallPiece(0, -d / 2 + T / 2, w, T, 0, h); rect(0, -d / 2 + T / 2, w, T);
  wallPiece(-w / 2 + T / 2, 0, T, d, 0, h); rect(-w / 2 + T / 2, 0, T, d);
  wallPiece(w / 2 - T / 2, 0, T, d, 0, h); rect(w / 2 - T / 2, 0, T, d);
  for (const sx of [-1, 1]) { wallPiece(sx * (DOOR_W / 2 + sideL / 2), d / 2 - T / 2, sideL, T, 0, h); rect(sx * (DOOR_W / 2 + sideL / 2), d / 2 - T / 2, sideL, T); }
  wallPiece(0, d / 2 - T / 2, DOOR_W, T, DOOR_H, h - DOOR_H);
  // пол, цоколь, крыша с парапетом, полоса цвета бизнеса
  g.add(box(w - 2 * T, 0.05, d - 2 * T, mat(plan.floor, { roughness: 0.55 }), 0, 0.025, 0, { cast: false }));
  g.add(block(w + 0.2, 0.5, 0.12, M.dark, 0, 0, d / 2 + 0.04));
  g.add(block(w, 0.25, d, M.roof, 0, h - 0.25, 0));
  g.add(block(w + 0.3, 0.8, 0.3, M.accent, 0, h - 0.8, d / 2)); g.add(block(w + 0.3, 0.8, 0.3, M.accent, 0, h - 0.8, -d / 2));
  g.add(block(0.3, 0.8, d + 0.3, M.accent, w / 2, h - 0.8, 0)); g.add(block(0.3, 0.8, d + 0.3, M.accent, -w / 2, h - 0.8, 0));
  for (const [pw, pd, px, pz] of [[w + 0.3, 0.25, 0, d / 2], [w + 0.3, 0.25, 0, -d / 2], [0.25, d + 0.3, w / 2, 0], [0.25, d + 0.3, -w / 2, 0]]) g.add(block(pw, 0.6, pd, M.accent, px, h, pz));
  g.add(block(2.4, 1.0, 1.8, M.roof, w / 4, h, -d / 4));
  // вход: рама, раздвинутые стеклянные двери, козырёк, ступень, коврик
  for (const sx of [-1, 1]) g.add(block(0.25, DOOR_H, T + 0.1, M.frame, sx * (DOOR_W / 2 + 0.12), 0, d / 2 - T / 2));
  g.add(block(DOOR_W + 0.5, 0.25, T + 0.1, M.frame, 0, DOOR_H, d / 2 - T / 2));
  const doorGlass = cm(C.glass, { transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.2, depthWrite: false });
  for (const sx of [-1, 1]) g.add(block(1.45, DOOR_H - 0.2, 0.08, doorGlass, sx * (DOOR_W / 2 + 0.85), 0.05, d / 2 - T - 0.1, { cast: false }));
  const awning = box(DOOR_W + 2, 0.18, 2.2, M.accent); awning.position.set(0, DOOR_H + 0.5, d / 2 + 1.1); awning.rotation.x = -0.12; g.add(awning);
  g.add(block(DOOR_W + 1.2, 0.15, 1.2, mat(0xa8a29e), 0, 0, d / 2 + 0.7));
  g.add(box(DOOR_W - 0.4, 0.02, 1.4, mat(0x3f3f46, { roughness: 1 }), 0, 0.06, d / 2 - 1, { cast: false }));
  // окна сквозь стену: видны и снаружи, и из зала; рамы снаружи
  const winY = h >= 6 ? [Math.min(2.4, h * 0.32), h * 0.66] : [h * 0.45];
  for (const wy of winY) {
    for (let i = -w / 2 + 3; i <= w / 2 - 3; i += 4) {
      if (Math.abs(i) < DOOR_W / 2 + 1.2 && wy < DOOR_H + 0.6) continue;
      g.add(box(2, 1.6, T + 0.06, M.win, i, wy, d / 2 - T / 2, { cast: false }));
      g.add(block(2.3, 0.12, 0.3, M.frame, i, wy - 0.86, d / 2 + 0.12));
      g.add(block(2.2, 0.08, 0.16, M.frame, i, wy + 0.8, d / 2 + 0.08));
    }
    for (let i = -d / 2 + 3; i <= d / 2 - 3; i += 4) for (const sx of [-1, 1]) g.add(box(T + 0.06, 1.6, 2, M.win, sx * (w / 2 - T / 2), wy, i, { cast: false }));
  }
  windows.push({ material: M.win });
  const label = labelSprite(sign || name, { size: 30, color: '#ffffff', bg: 'rgba(37,99,235,0.95)' });
  label.position.set(0, h + 2.4, 0); g.add(label);

  // ---------- зал ----------
  const hall = new THREE.Group(); hall.position.y = 0.05; g.add(hall);
  const cz = -d / 2 + (d >= 10 ? 2.2 : 1.6); // стойка
  const staffZ = cz - 1.0;
  const serve = { x, z: z + cz + 1.5 };
  const things = [[counter(plan.counterW, plan.counterColor), 0, cz], ...plan.items(w, d, makers)];
  for (const [thing, , , , , extra] of things) if (extra) thing.add(extra);
  const rects = F.arrange(hall, things.map(([t, ix, iz, rot = 0, col = true]) => [t, ix, iz, rot, col]), { ox: x, oz: z });
  for (const r of rects) { r.lv = 0; r.shop = type; walls.push(r); }
  if (plan.onCounter) for (const [thing, ix] of plan.onCounter(cz)) { thing.position.set(ix, 1.11, cz - 0.05); hall.add(thing); }
  // меню над стойкой и подсветка
  const menu = textPlane(plan.menu, Math.min(5, w - 4), 0.8, { bg: '#18181b', color: '#ffffff' });
  menu.position.set(0, 2.7, -d / 2 + T + 0.03); hall.add(menu);
  const lampMat = mat(0xfef9c3, { emissive: C.warm, emissiveIntensity: 0 });
  windows.push({ material: lampMat });
  for (const [lx, lz] of plan.lamps) { const p = pendant(lampMat, h); p.position.set(lx, 0, lz); hall.add(p); }
  // сотрудник за стойкой: дышит, моргает, иногда поворачивает голову
  const staff = makePerson(`staff-${type}`, null, LOOKS[type]);
  staff.position.set(0.4, 0, staffZ); hall.add(staff);
  const phase = (type.length * 0.37) % 1;
  animated.push((t) => animatePerson(staff, t + phase * 10, 'idle'));

  scene.add(g);
  const inside = (p) => Math.abs(p.x - x) < w / 2 && Math.abs(p.z - z) < d / 2;
  let cut = false;
  return {
    type, name, x, z, w, d, h, group: g, plane,
    door: { x, z: z + d / 2 + 2.5 },
    counter: serve,
    inside,
    // из любой точки зала к выходу: на свободный проход по центру и наружу
    exit: (p) => [{ x: p.x, z: p.z }, { x, z: Math.max(p.z, serve.z) }, { x, z: z + d / 2 - 0.6 }, { x, z: z + d / 2 + 2.5 }],
    setCut(on) {
      if (on === cut) return;
      cut = on;
      plane.constant = on ? CUT : 1e6;
      label.visible = !on;
    },
    cutTop: CUT,
    /** Сотрудник поворачивается к покупателю в зале (не дальше, чем позволяет стойка) */
    greet(p, dt) {
      let a = p ? Math.atan2(p.x - (x + 0.4), p.z - (z + staffZ)) : 0;
      a = Math.max(-1.1, Math.min(1.1, a));
      staff.rotation.y += (a - staff.rotation.y) * Math.min(1, dt * 4);
    },
  };
}
