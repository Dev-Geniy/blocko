// Мебель для домов и офисов Blocko City. Каждая вещь — группа, стоит на полу (y = 0),
// лицом к +z; в userData.size — занимаемое место [ширина, глубина] для столкновений.
import { THREE, mat, block, box, softBlock } from './city-kit.js';

const C = {
  wood: 0xb08968, woodDark: 0x6b4f3a, woodLight: 0xd6b892, white: 0xf5f5f4, offWhite: 0xe7e5e4,
  dark: 0x27272a, steel: 0xa1a1aa, black: 0x18181b, leaf: 0x3f9b54, leafLight: 0x6cc06f, pot: 0xc2410c,
  water: 0x7dd3fc, glow: 0xfff1c1,
};
const glowMat = () => mat(C.glow, { emissive: C.glow, emissiveIntensity: 0.6 });
const screenMat = () => mat(0x0f172a, { emissive: 0x3b82f6, emissiveIntensity: 0.35, roughness: 0.3 });

function item(w, d, ...parts) {
  const g = new THREE.Group();
  for (const p of parts) g.add(p);
  g.userData.size = [w, d];
  return g;
}
function legs4(w, d, h, m, inset = 0.06, t = 0.06) {
  return [[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => block(t, h, t, m, sx * (w / 2 - inset), 0, sz * (d / 2 - inset)));
}

export function bed(color = 0x3b82f6, w = 1.6, l = 2.1) {
  const parts = [
    block(w, 0.32, l, mat(C.wood)),
    block(w - 0.08, 0.22, l - 0.12, mat(C.white), 0, 0.32, 0.02),
    block(w - 0.02, 0.07, l * 0.62, mat(color), 0, 0.52, l * 0.18),
    block(w, 1.0, 0.1, mat(C.woodDark), 0, 0, -l / 2 + 0.05),
  ];
  const n = w > 1.2 ? 2 : 1;
  for (let i = 0; i < n; i++) parts.push(block(n === 2 ? w / 2 - 0.15 : w - 0.3, 0.12, 0.34, mat(C.white), n === 2 ? (i ? 1 : -1) * w / 4 : 0, 0.54, -l / 2 + 0.36));
  return item(w, l, ...parts);
}

export function nightstand() {
  const lamp = new THREE.Mesh(new THREE.ConeGeometry(0.15, 0.2, 12, 1, true), glowMat());
  lamp.position.y = 0.8;
  return item(0.5, 0.45, block(0.5, 0.5, 0.45, mat(C.woodLight)), block(0.06, 0.2, 0.06, mat(C.dark), 0, 0.5, 0), lamp);
}

export function wardrobe(w = 1.4) {
  const parts = [block(w, 2.1, 0.6, mat(C.woodLight)), block(0.02, 1.9, 0.02, mat(C.woodDark), 0, 0.1, 0.31)];
  for (const sx of [-1, 1]) parts.push(block(0.03, 0.3, 0.04, mat(C.steel, { metalness: 0.6, roughness: 0.3 }), sx * 0.1, 0.9, 0.32));
  return item(w, 0.6, ...parts);
}

export function sofa(color = 0x64748b, len = 2.2) {
  const m = mat(color, { roughness: 0.95 });
  const parts = [
    softBlock(len, 0.42, 0.9, m, 0, 0, 0, { r: 0.08 }), softBlock(len, 0.52, 0.24, m, 0, 0.36, -0.33, { r: 0.1 }),
    softBlock(0.24, 0.32, 0.9, m, -len / 2 + 0.12, 0.36, 0, { r: 0.1 }), softBlock(0.24, 0.32, 0.9, m, len / 2 - 0.12, 0.36, 0, { r: 0.1 }),
  ];
  const seats = Math.max(1, Math.round((len - 0.48) / 0.7));
  const sw = (len - 0.48) / seats;
  const cush = mat(new THREE.Color(color).multiplyScalar(1.15).getHex(), { roughness: 0.95 });
  for (let i = 0; i < seats; i++) parts.push(softBlock(sw - 0.04, 0.14, 0.62, cush, -len / 2 + 0.24 + sw * (i + 0.5), 0.38, 0.1, { r: 0.06 }));
  return item(len, 0.9, ...parts);
}
export const armchair = (color) => sofa(color, 1.0);

/**
 * Угловой диван: основная часть вдоль x (lenA, лицом к +z), с правого (+x) конца — вторая часть к +z (lenB),
 * сидят на ней лицом к −x. Угол общий. Подлокотники — у свободных концов.
 */
export function cornerSofa(color = 0x1f2937, lenA = 2.2, lenB = 1.9) {
  const m = mat(color, { roughness: 0.95 });
  const cush = mat(new THREE.Color(color).multiplyScalar(1.15).getHex(), { roughness: 0.95 });
  const D = 0.9, ex = lenA / 2; // глубина сиденья; правый край
  const legX = ex - D / 2, z0 = -D / 2, legCz = z0 + lenB / 2;
  const parts = [
    softBlock(lenA, 0.42, D, m, 0, 0, 0, { r: 0.08 }), // основание вдоль x
    softBlock(D, 0.42, lenB - D, m, legX, 0, z0 + D + (lenB - D) / 2, { r: 0.08 }), // основание второй части
    softBlock(lenA, 0.52, 0.24, m, 0, 0.36, -0.33, { r: 0.1 }), // спинка вдоль x
    softBlock(0.24, 0.52, lenB, m, ex - 0.12, 0.36, legCz, { r: 0.1 }), // спинка второй части
    softBlock(0.24, 0.32, D, m, -ex + 0.12, 0.36, 0, { r: 0.1 }), // левый подлокотник
    softBlock(D, 0.32, 0.24, m, legX, 0.36, z0 + lenB - 0.12, { r: 0.1 }), // подлокотник в конце второй части
  ];
  // подушки: основная часть до угла, угол, вторая часть после угла
  const runA = lenA - 0.24 - D, nA = Math.max(1, Math.round(runA / 0.7)), swA = runA / nA;
  for (let i = 0; i < nA; i++) parts.push(softBlock(swA - 0.04, 0.14, 0.62, cush, -ex + 0.24 + swA * (i + 0.5), 0.38, 0.1, { r: 0.06 }));
  parts.push(softBlock(D - 0.3, 0.14, 0.62, cush, legX - 0.1, 0.38, 0.1, { r: 0.06 }));
  const runB = lenB - D - 0.24, nB = Math.max(1, Math.round(runB / 0.7)), swB = runB / nB;
  for (let i = 0; i < nB; i++) parts.push(softBlock(0.62, 0.14, swB - 0.04, cush, legX - 0.1, 0.38, z0 + D + swB * (i + 0.5), { r: 0.06 }));
  return item(lenA, D, ...parts);
}

export function coffeeTable(w = 1.1, d = 0.6) {
  return item(w, d, softBlock(w, 0.05, d, mat(C.woodDark, { roughness: 0.5 }), 0, 0.36, 0, { r: 0.02 }), ...legs4(w, d, 0.36, mat(C.dark)));
}

/** Столик для лаунжа: толстая столешница из ореха со скруглением, тумба-основание, w — по x, d — по z */
export function loungeTable(w = 0.85, d = 1.5) {
  const walnut = mat(0x6b4226, { roughness: 0.45 });
  return item(w, d,
    softBlock(w, 0.07, d, walnut, 0, 0.36, 0, { r: 0.03 }),
    softBlock(w - 0.25, 0.3, d - 0.4, mat(0x3f2a1a, { roughness: 0.6 }), 0, 0.06, 0, { r: 0.03 }),
    box(w - 0.3, 0.012, d - 0.5, mat(0x1f2937, { roughness: 0.8 }), 0, 0.436, 0, { cast: false }));
}

export function rug(w, d, color = 0xd4c4a8) {
  const r = box(w, 0.02, d, mat(color, { roughness: 1 }), 0, 0.012, 0, { cast: false });
  const g = item(0, 0, r);
  return g;
}

export function tv(w = 1.6) {
  const scr = box(w - 0.1, 0.85, 0.06, screenMat(), 0, 0.5 + 0.55, 0);
  return item(w, 0.42, block(w, 0.5, 0.42, mat(C.woodDark)), scr, box(w - 0.04, 0.89, 0.04, mat(C.black), 0, 1.05, -0.04));
}

/** Открытый стеллаж: задняя стенка, бока, полки, на полках книги корешками наружу (front — к +z) */
export function bookshelf(w = 1.2) {
  const H = 1.9, D = 0.35, t = 0.035, wood = mat(C.woodLight), back = mat(C.woodDark);
  // детали не перекрываются и не делят общих граней: задник и цоколь — между боковинами, крышка — поверх них
  // и чуть шире (иначе совпадающие плоскости мерцают)
  const parts = [
    block(w - t * 2, H - t - 0.08, t, back, 0, 0.08, -D / 2 + t / 2),
    block(t, H - t, D, wood, -w / 2 + t / 2, 0, 0), block(t, H - t, D, wood, w / 2 - t / 2, 0, 0),
    block(w + 0.02, t, D + 0.02, wood, 0, H - t, 0.01), block(w - t * 2, 0.08, D - 0.01, wood, 0, 0, 0.005),
  ];
  const levels = [0.08, 0.52, 0.96, 1.4];
  for (const y of levels.slice(1)) parts.push(block(w - t * 2, t, D - t, wood, 0, y - t, t / 2));
  const colors = [0x2563eb, 0xdc2626, 0x16a34a, 0xeab308, 0x7c3aed, 0x0ea5e9, 0xf97316, 0x334155];
  levels.forEach((y0, s) => {
    let x = -w / 2 + t + 0.03;
    for (let k = 0; x < w / 2 - t - 0.12; k++) {
      // в каждом ряду — промежуток: стопка лежит или стоит статуэтка
      if ((k + s) % 9 === 6) { parts.push(block(0.16, 0.05, 0.2, mat(colors[(k + 2) % colors.length]), x + 0.08, y0, 0.02), block(0.16, 0.05, 0.2, mat(colors[(k + 5) % colors.length]), x + 0.08, y0 + 0.05, 0.02)); x += 0.2; continue; }
      const bw = 0.045 + ((k * 7 + s * 3) % 4) * 0.012;
      const bh = 0.36 - ((k + s) % 3) * 0.05;
      parts.push(block(bw, bh, 0.24, mat(colors[(k * 3 + s) % colors.length], { roughness: 0.8 }), x + bw / 2, y0, 0.03));
      x += bw + 0.008;
    }
  });
  return item(w, D, ...parts);
}

export function chair(color = C.woodDark) {
  const m = mat(color);
  return item(0.45, 0.45, block(0.45, 0.05, 0.45, m, 0, 0.45, 0), block(0.45, 0.5, 0.05, m, 0, 0.5, -0.2), ...legs4(0.45, 0.45, 0.45, m, 0.04, 0.04));
}

export function table(w = 1.4, d = 0.85) {
  return item(w, d, block(w, 0.05, d, mat(C.wood), 0, 0.75, 0), ...legs4(w, d, 0.75, mat(C.woodDark)));
}

/**
 * Овальный стол переговорной (w — ширина по x, d — длина по z): орех со светлой кромкой, вставка из тёмной кожи,
 * подсветка под столешницей и две колонны-опоры; посередине — порт с розетками.
 */
export function ovalTable(w = 2.0, d = 5.0) {
  const g = new THREE.Group();
  const ell = (sx, sz, h, m, y) => {
    const o = new THREE.Mesh(new THREE.CylinderGeometry(0.5, 0.5, h, 56), m);
    o.scale.set(sx, 1, sz); o.position.y = y; o.castShadow = true; o.receiveShadow = true;
    return o;
  };
  g.add(ell(w, d, 0.06, mat(0x6b4226, { roughness: 0.35 }), 0.75));
  g.add(ell(w + 0.04, d + 0.04, 0.025, mat(0xd6b892, { roughness: 0.4 }), 0.715));
  g.add(ell(w - 0.5, d - 0.7, 0.012, mat(0x1f2937, { roughness: 0.8 }), 0.785));
  const glow = ell(w - 0.3, d - 0.3, 0.01, mat(0xfff1c1, { emissive: 0xfff1c1, emissiveIntensity: 0.8 }), 0.69);
  glow.castShadow = false; g.add(glow);
  const leg = mat(0x27272a, { metalness: 0.6, roughness: 0.3 });
  for (const z of [-d / 4, d / 4]) {
    g.add(block(0.3, 0.68, 0.3, leg, 0, 0.02, z));
    g.add(ell(0.9, 0.9, 0.04, leg, 0.02).translateZ(z));
  }
  g.add(block(0.34, 0.02, 0.16, mat(0xa1a1aa, { metalness: 0.7, roughness: 0.25 }), 0, 0.79, 0));
  g.userData.size = [w, d];
  return g;
}

/** Обеденный стол с n стульями вокруг */
export function dining(n = 4) {
  const g = table(n > 2 ? 1.6 : 1.0, 0.9);
  const pos = n > 2 ? [[-0.4, -0.75, 0], [0.4, -0.75, 0], [-0.4, 0.75, Math.PI], [0.4, 0.75, Math.PI]] : [[0, -0.75, 0], [0, 0.75, Math.PI]];
  for (const [x, z, r] of pos.slice(0, n)) { const c = chair(); c.position.set(x, 0, z); c.rotation.y = r; g.add(c); }
  g.userData.size = [n > 2 ? 1.6 : 1.0, 1.9];
  return g;
}

export function kitchen(len = 2.4) {
  const parts = [
    block(len, 0.88, 0.6, mat(C.white)),
    block(len + 0.04, 0.05, 0.64, mat(C.dark), 0, 0.88, 0),
    block(0.5, 0.04, 0.4, mat(C.steel, { metalness: 0.7, roughness: 0.25 }), -len / 2 + 0.5, 0.92, 0.02),
    block(0.55, 0.02, 0.5, mat(C.black), len / 2 - 0.5, 0.93, 0.02),
    block(len, 0.6, 0.04, mat(C.offWhite), 0, 0.93, -0.3),
    block(len, 0.7, 0.35, mat(C.white), 0, 1.55, -0.12),
  ];
  for (let x = -len / 2 + 0.3; x < len / 2; x += 0.6) parts.push(block(0.2, 0.02, 0.02, mat(C.steel), x, 0.75, 0.31));
  return item(len, 0.6, ...parts);
}

export function fridge() {
  return item(0.75, 0.7, block(0.75, 1.85, 0.7, mat(0xd4d4d8, { metalness: 0.3, roughness: 0.4 })), block(0.73, 0.02, 0.02, mat(C.dark), 0, 1.2, 0.36), block(0.03, 0.4, 0.04, mat(C.dark), 0.3, 1.35, 0.37));
}

export function bathtub() {
  return item(1.7, 0.8, block(1.7, 0.55, 0.8, mat(C.white, { roughness: 0.3 })), block(1.5, 0.02, 0.6, mat(C.water, { roughness: 0.1, transparent: true, opacity: 0.8 }), 0, 0.5, 0));
}

export function toilet() {
  const bowl = new THREE.Mesh(new THREE.CylinderGeometry(0.2, 0.16, 0.42, 14), mat(C.white, { roughness: 0.3 }));
  bowl.position.set(0, 0.21, 0.08); bowl.castShadow = true;
  return item(0.45, 0.65, bowl, block(0.42, 0.42, 0.18, mat(C.white, { roughness: 0.3 }), 0, 0.3, -0.22));
}

export function washbasin() {
  return item(0.7, 0.45, block(0.7, 0.8, 0.45, mat(C.woodLight)), block(0.5, 0.06, 0.35, mat(C.white, { roughness: 0.3 }), 0, 0.8, 0.02), block(0.6, 0.8, 0.02, mat(0xc7d2fe, { metalness: 0.8, roughness: 0.1 }), 0, 1.1, -0.22));
}

export function plant(h = 1.2) {
  const pot = new THREE.Mesh(new THREE.CylinderGeometry(0.22, 0.17, 0.4, 12), mat(C.pot));
  pot.position.y = 0.2; pot.castShadow = true;
  const parts = [pot];
  const geo = new THREE.IcosahedronGeometry(0.32, 0);
  for (let i = 0; i < 3; i++) {
    const l = new THREE.Mesh(geo, mat(i % 2 ? C.leaf : C.leafLight, { flatShading: true }));
    l.position.set(Math.cos(i * 2.1) * 0.12, 0.45 + (h - 0.45) * (0.4 + i * 0.25), Math.sin(i * 2.1) * 0.12);
    l.scale.setScalar(0.8 + i * 0.12); l.castShadow = true;
    parts.push(l);
  }
  const g = item(0.45, 0.45, ...parts);
  g.userData.pass = true; // сквозь растения можно пройти, как сквозь кресла
  return g;
}

export function floorLamp() {
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.24, 0.3, 14, 1, true), glowMat());
  shade.position.y = 1.55;
  const g = item(0.35, 0.35, block(0.35, 0.04, 0.35, mat(C.dark)), block(0.04, 1.45, 0.04, mat(C.dark)), shade);
  g.userData.pass = true; // и сквозь торшер
  return g;
}

/** Приставной круглый столик с настольной лампой (у дивана в кабинете руководителя) */
export function sideTable() {
  const top = new THREE.Mesh(new THREE.CylinderGeometry(0.26, 0.26, 0.04, 20), mat(C.woodDark, { roughness: 0.4 }));
  top.position.y = 0.58; top.castShadow = true;
  const leg = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.03, 0.56, 8), mat(C.dark)); leg.position.y = 0.28;
  const foot = new THREE.Mesh(new THREE.CylinderGeometry(0.18, 0.2, 0.03, 16), mat(C.dark)); foot.position.y = 0.015;
  const shade = new THREE.Mesh(new THREE.CylinderGeometry(0.09, 0.13, 0.18, 14, 1, true), glowMat()); shade.position.set(0.05, 0.92, -0.04);
  const stem = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.3, 6), mat(0xb08d57, { metalness: 0.7, roughness: 0.3 })); stem.position.set(0.05, 0.74, -0.04);
  const book = block(0.18, 0.04, 0.24, mat(0x7c2d12), -0.08, 0.6, 0.06);
  const g = item(0.52, 0.52, top, leg, foot, shade, stem, book);
  g.userData.book = book; // книгу на столике можно нажать (у директора — своя ссылка)
  return g;
}

export function workDesk(w = 1.4) {
  const lid = box(0.5, 0.34, 0.02, screenMat(), 0, 0.95, -0.1);
  lid.rotation.x = -0.25;
  const g = item(w, 0.7, block(w, 0.05, 0.7, mat(C.white), 0, 0.73, 0), ...legs4(w, 0.7, 0.73, mat(C.dark)), block(0.5, 0.02, 0.34, mat(C.dark), 0, 0.78, 0.08), lid);
  const c = chair(0x334155); c.position.set(0, 0, 0.65); c.rotation.y = Math.PI; g.add(c);
  g.userData.size = [w, 0.7];
  return g;
}

/** Лестница: поднимается от z = +run/2 к z = −run/2 */
export function stairs(width = 1.1, run = 5.2, rise = 3.2, steps = 16) {
  const parts = [];
  const sd = run / steps, sh = rise / steps;
  for (let i = 0; i < steps; i++) parts.push(block(width, sh * (i + 1), sd, mat(C.woodLight), 0, 0, run / 2 - sd * (i + 0.5)));
  parts.push(block(0.05, 0.9, run, mat(C.dark), width / 2 + 0.03, rise * 0.5, 0));
  return item(width, run, ...parts);
}

/** Выставить мебель по списку [вещь, x, z, поворот] в группу и вернуть прямоугольники для столкновений */
export function arrange(group, list, { y = 0, ox = 0, oz = 0, solid = true } = {}) {
  const rects = [];
  for (const [thing, x, z, rot = 0, collide = true] of list) {
    thing.position.set(x, y, z);
    thing.rotation.y = rot;
    group.add(thing);
    const [w, d] = thing.userData.size || [0, 0];
    if (!solid || !collide || !w || !d || thing.userData.pass) continue;
    const turned = Math.abs(Math.sin(rot)) > 0.5;
    const hw = (turned ? d : w) / 2, hd = (turned ? w : d) / 2;
    rects.push({ x1: ox + x - hw, z1: oz + z - hd, x2: ox + x + hw, z2: oz + z + hd });
  }
  return rects;
}
