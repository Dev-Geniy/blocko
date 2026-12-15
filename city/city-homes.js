// Дома Blocko City: домик, дом и коттедж с комнатами, дверями, окнами и мебелью.
// Зайти можно в любой дом. Когда герой внутри, крыша и верх стен срезаются плоскостью —
// видно комнату, где он стоит. Мебель строится, только когда герой рядом, и убирается, когда ушёл.
import { THREE, mat, clipMat, box, block, labelSprite, hashStr, disposeGroup } from './city-kit.js';
import * as F from './city-furniture.js';

const T = 0.2; // толщина стен
// Стены в полтора раза выше прежних: просторные комнаты с высокими окнами
const TALL = 1.5;
const STOREY = 3.0 * TALL + 0.2; // второй этаж коттеджа
const WIN_UP = 0.7, DOOR_UP = 0.35; // насколько выше стали окна и двери
const NEAR = 28, FAR = 40; // мебель строится ближе NEAR, убирается дальше FAR

const WALLS = [0xfafaf9, 0xf5efe6, 0xe2e8f0, 0xdcebd9, 0xf3d9c6, 0xe7e5e4];
const ROOFS = [0x52525b, 0x7c2d12, 0x334155, 0x3f6212, 0x57534e];
const TRIMS = [0xffffff, 0x27272a, 0x1e3a8a, 0x78350f];

/**
 * Планировки. Координаты от центра дома, вход с +z (к дороге).
 * Отверстия: c — центр по стене, w — ширина, b/t — низ и верх, door — дверь.
 */
const PLANS = {
  hut: {
    W: 7, D: 6.5, H: 2.8 * TALL, roofH: 1.8, chimney: false,
    walls: [
      { axis: 'x', at: 3.25, from: -3.5, to: 3.5, holes: [{ c: 1.8, w: 1.2, b: 0, t: 2.15, door: true }, { c: -1.5, w: 1.4, b: 0.9, t: 2.0 }] },
      { axis: 'x', at: -3.25, from: -3.5, to: 3.5, holes: [{ c: -1.6, w: 1.2, b: 1.0, t: 2.0 }, { c: 1.6, w: 1.2, b: 1.1, t: 2.0 }] },
      { axis: 'z', at: -3.5, from: -3.25, to: 3.25, holes: [{ c: 0.2, w: 1.4, b: 0.9, t: 2.0 }] },
      { axis: 'z', at: 3.5, from: -3.25, to: 3.25, holes: [{ c: -0.6, w: 1.2, b: 0.9, t: 2.0 }] },
    ],
    door: { x: 1.8 },
    furniture: () => [
      [F.bed(0x3b82f6, 1.4, 2.0), -2.6, -1.9], [F.nightstand(), -1.45, -2.75],
      [F.kitchen(2.2), 1.3, -2.85], [F.fridge(), 2.95, -2.8], [F.dining(2), 1.0, 0.2, Math.PI / 2],
      [F.rug(2.4, 1.8, 0xe9d8a6), -1.6, 1.4, 0, false], [F.armchair(0x0ea5e9), -2.7, 1.5, Math.PI / 2], [F.floorLamp(), -3.0, 2.75], [F.plant(1.2), 3.0, 2.75],
    ],
  },
  house: {
    W: 10, D: 9, H: 2.9 * TALL, roofH: 2.0, chimney: true,
    walls: [
      { axis: 'x', at: 4.5, from: -5, to: 5, holes: [{ c: -2.5, w: 1.2, b: 0, t: 2.2, door: true }, { c: -0.6, w: 1.4, b: 0.9, t: 2.1 }, { c: 3, w: 1.6, b: 0.9, t: 2.1 }] },
      { axis: 'x', at: -4.5, from: -5, to: 5, holes: [{ c: -2.6, w: 1.6, b: 1.15, t: 2.1 }, { c: 3, w: 1.6, b: 0.9, t: 2.1 }] },
      { axis: 'z', at: -5, from: -4.5, to: 4.5, holes: [{ c: 0.5, w: 1.6, b: 0.9, t: 2.1 }] },
      { axis: 'z', at: 5, from: -4.5, to: 4.5, holes: [{ c: -0.8, w: 1.6, b: 0.9, t: 2.1 }] },
      { axis: 'z', at: 1, from: -4.5, to: 4.5, inner: true, holes: [{ c: -2.6, w: 1.1, b: 0, t: 2.2, door: true }] },
    ],
    door: { x: -2.5 },
    furniture: () => [
      [F.kitchen(2.6), -2.6, -4.05], [F.fridge(), -0.45, -4.0], [F.dining(4), -2.4, -1.4],
      [F.sofa(0x64748b, 2.2), -4.4, 2.2, Math.PI / 2], [F.coffeeTable(1.1, 0.6), -2.6, 2.2, Math.PI / 2], [F.tv(1.6), 0.5, 2.2, -Math.PI / 2],
      [F.rug(2.8, 2.4, 0xd6c7a1), -2.5, 2.2, 0, false], [F.plant(1.3), 0.35, 4.0], [F.floorLamp(), -4.5, 3.95],
      [F.bed(0x6366f1, 1.6, 2.1), 3.4, -2.9], [F.nightstand(), 2.25, -3.95], [F.nightstand(), 4.55, -3.95],
      [F.wardrobe(1.4), 4.55, 1.4, -Math.PI / 2], [F.workDesk(1.4), 2.7, 3.85, Math.PI], [F.rug(2.2, 1.8, 0xc7d2fe), 3.2, 0, 0, false],
    ],
  },
  cottage: {
    W: 12, D: 11, H: 3.0 * TALL, roofH: 2.4, chimney: true, upper: true,
    walls: [
      { axis: 'x', at: 5.5, from: -6, to: 6, holes: [{ c: -1.5, w: 1.2, b: 0, t: 2.3, door: true }, { c: -4, w: 1.8, b: 0.9, t: 2.2 }, { c: 2.5, w: 1.8, b: 0.9, t: 2.2 }] },
      { axis: 'x', at: -5.5, from: -6, to: 6, holes: [{ c: -3.5, w: 1.6, b: 0.9, t: 2.2 }, { c: 1.5, w: 1.6, b: 1.15, t: 2.2 }] },
      { axis: 'z', at: -6, from: -5.5, to: 5.5, holes: [{ c: -2, w: 1.6, b: 0.9, t: 2.2 }, { c: 2.2, w: 1.6, b: 0.9, t: 2.2 }] },
      { axis: 'z', at: 6, from: -5.5, to: 5.5, holes: [{ c: 3.6, w: 1.4, b: 0.9, t: 2.2 }] },
    ],
    upperWalls: [
      { axis: 'x', at: 5.5, from: -6, to: 6, holes: [{ c: -3, w: 1.6, b: 0.9, t: 2.1 }, { c: 2.5, w: 1.2, b: 1.2, t: 2.1 }] },
      { axis: 'x', at: -5.5, from: -6, to: 6, holes: [{ c: -3, w: 1.6, b: 0.9, t: 2.1 }, { c: 2, w: 1.4, b: 0.9, t: 2.1 }] },
      { axis: 'z', at: -6, from: -5.5, to: 5.5, holes: [{ c: 0, w: 1.6, b: 0.9, t: 2.1 }] },
      { axis: 'z', at: 6, from: -5.5, to: 5.5, holes: [{ c: 3.6, w: 1.2, b: 1.2, t: 2.1 }] },
      { axis: 'z', at: 0.5, from: -5.5, to: 5.5, inner: true, holes: [{ c: -1.5, w: 1.1, b: 0, t: 2.2, door: true }] },
      { axis: 'x', at: 1.9, from: 0.5, to: 6, inner: true, holes: [{ c: 2.0, w: 1.0, b: 0, t: 2.2, door: true }] },
    ],
    door: { x: -1.5 },
    stairs: { x: 5.2, z: -1.0, w: 1.1, run: 5.2 }, // поднимается к −z
    furniture: () => [
      [F.sofa(0x475569, 2.6), -5.3, 1.2, Math.PI / 2], [F.coffeeTable(1.2, 0.7), -3.3, 1.2, Math.PI / 2], [F.tv(1.8), -1.2, 1.2, -Math.PI / 2],
      [F.armchair(0x2563eb), -3.3, 3.5, Math.PI], [F.rug(3.4, 3.0, 0xd4c4a8), -3.3, 1.4, 0, false], [F.bookshelf(1.4), -4.3, -5.15],
      [F.floorLamp(), -5.4, 4.8], [F.plant(1.5), 5.3, 4.9], [F.plant(1.2), 0.4, 4.9],
      [F.kitchen(3), 1.4, -5.05], [F.fridge(), 3.5, -5.0], [F.dining(4), 1.4, -1.7],
    ],
    upperFurniture: () => [
      [F.bed(0xdb2777, 1.8, 2.1), -3, -4.3], [F.nightstand(), -4.3, -5.0], [F.nightstand(), -1.7, -5.0],
      [F.wardrobe(1.6), -5.55, 2.5, Math.PI / 2], [F.workDesk(1.4), -1.2, 4.9, Math.PI], [F.rug(2.6, 2.0, 0xfbcfe8), -3, -1.8, 0, false],
      [F.armchair(0x7c3aed), -5.2, -0.6, Math.PI / 2], [F.plant(1.3), -0.2, -5.0], [F.bookshelf(1.2), 3.0, -5.15],
      [F.bathtub(), 4.9, 4.85], [F.toilet(), 1.2, 5.0, Math.PI], [F.washbasin(), 3.0, 5.2, Math.PI], [F.plant(1.0), 5.5, 2.4],
    ],
  },
};

export const homeSize = (kind) => { const p = PLANS[kind]; return p ? { W: p.W, D: p.D } : null; };

/**
 * Дома города. walls — общие стены (у стен дома уровень lv: 0 — первый этаж, 1 — второй), windows — что светится ночью.
 * Возвращает { place(lot, kind, ownerName), update(pos, level), at(p) }.
 */
export function makeHomes(scene, { walls, windows }) {
  const homes = new Map();

  function build(lot, kind, ownerName) {
    const P = PLANS[kind];
    const key = `${lot.x},${lot.z}`;
    const h = hashStr(key);
    const x = lot.x, z = lot.z;
    const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);
    const cm = (color, extra) => clipMat(plane, color, extra);
    const M = {
      wall: cm(WALLS[h % WALLS.length]), trim: cm(TRIMS[(h >>> 3) % TRIMS.length]), roof: cm(ROOFS[(h >>> 6) % ROOFS.length], { roughness: 0.7 }),
      frame: cm(0xffffff), slab: cm(0xd6d3d1), wood: cm(0xc8a27a, { roughness: 0.6 }), door: cm(0x7c4a2d), handle: cm(0xd4d4d8, { metalness: 0.8, roughness: 0.3 }),
      glass: cm(0xbfdbfe, { transparent: true, opacity: 0.45, roughness: 0.05, metalness: 0.2, emissive: 0xfff3c4, emissiveIntensity: 0, depthWrite: false }),
    };
    const g = new THREE.Group(); g.position.set(x, 0, z);
    const rects = [];
    const rect = (x1, z1, x2, z2, lv, cam) => { const r = { x1: x + x1, z1: z + z1, x2: x + x2, z2: z + z2, lv, house: key, cam: !!cam }; walls.push(r); rects.push(r); };

    // стена с проёмами вдоль оси; y0 — уровень пола
    function wallRun(spec, H, y0, lv) {
      const holes = spec.holes.map((o) => ({ ...o, t: o.t + (o.door ? DOOR_UP : WIN_UP) })).sort((a, b) => a.c - b.c);
      const len = spec.to - spec.from;
      const put = (c, w, b, hgt, m = M.wall) => {
        if (w <= 0.001 || hgt <= 0.001) return;
        const mm = spec.axis === 'x' ? block(w, hgt, T, m, c, y0 + b, spec.at) : block(T, hgt, w, m, spec.at, y0 + b, c);
        g.add(mm);
      };
      const solid = (a, b) => {
        if (b - a < 0.01) return;
        if (spec.axis === 'x') rect(a, spec.at - T, b, spec.at + T, lv, true); else rect(spec.at - T, a, spec.at + T, b, lv, true);
      };
      let cur = spec.from;
      let solidFrom = spec.from;
      for (const o of holes) {
        const a = o.c - o.w / 2, b = o.c + o.w / 2;
        put((cur + a) / 2, a - cur, 0, H);
        put(o.c, o.w, 0, o.b);
        put(o.c, o.w, o.t, H - o.t);
        if (o.door) { solid(solidFrom, a); solidFrom = b; }
        decorate(spec, o, y0);
        cur = b;
      }
      put((cur + spec.to) / 2, spec.to - cur, 0, H);
      solid(solidFrom, spec.to);
      return len;
    }

    // рама, стекло и подоконник окна; рама и открытая дверь для двери
    function decorate(spec, o, y0) {
      const along = (c, w, y, hgt, d, m, off = 0) => (spec.axis === 'x' ? block(w, hgt, d, m, c, y, spec.at + off) : block(d, hgt, w, m, spec.at + off, y, c));
      const ft = 0.07;
      if (o.door) {
        g.add(along(o.c - o.w / 2 - ft / 2, ft, y0, o.t + ft, T + 0.06, M.trim));
        g.add(along(o.c + o.w / 2 + ft / 2, ft, y0, o.t + ft, T + 0.06, M.trim));
        g.add(along(o.c, o.w + ft * 2, y0 + o.t, ft, T + 0.06, M.trim));
        if (spec.inner) return;
        // дверь открыта внутрь на петлях
        const leaf = new THREE.Group();
        const panel = block(o.w - 0.04, o.t - 0.02, 0.05, M.door, (o.w - 0.04) / 2, 0, 0);
        leaf.add(panel);
        leaf.add(block(0.05, 0.05, 0.12, M.handle, o.w - 0.16, 1.0, 0));
        const sign = Math.sign(spec.at) || 1;
        if (spec.axis === 'x') { leaf.position.set(o.c - o.w / 2, y0, spec.at - sign * 0.06); leaf.rotation.y = sign * 1.25; } else { leaf.position.set(spec.at - sign * 0.06, y0, o.c + o.w / 2); leaf.rotation.y = Math.PI / 2 + sign * 1.25; }
        g.add(leaf);
        return;
      }
      const hgt = o.t - o.b;
      g.add(along(o.c, o.w, y0 + o.b + 0.02, hgt - 0.04, 0.03, M.glass));
      for (const off of [-1, 1]) {
        g.add(along(o.c + off * (o.w / 2 - ft / 2), ft, y0 + o.b, hgt, T + 0.04, M.frame));
      }
      g.add(along(o.c, o.w, y0 + o.t - ft, ft, T + 0.04, M.frame));
      g.add(along(o.c, ft * 0.7, y0 + o.b, hgt, 0.08, M.frame));
      g.add(along(o.c, o.w + 0.2, y0 + o.b - 0.06, 0.06, T + 0.22, M.trim, 0));
    }

    const H = P.H;
    // пол и цоколь
    g.add(box(P.W - 0.2, 0.04, P.D - 0.2, mat(0xc8a27a, { roughness: 0.55 }), 0, 0.02, 0, { cast: false }));
    for (const [w, d, px, pz] of [[P.W + 0.1, 0.06, 0, P.D / 2 + 0.11], [P.W + 0.1, 0.06, 0, -P.D / 2 - 0.11], [0.06, P.D + 0.1, P.W / 2 + 0.11, 0], [0.06, P.D + 0.1, -P.W / 2 - 0.11, 0]]) g.add(block(w, 0.4, d, mat(0x52525b), px, 0, pz));
    for (const w of P.walls) wallRun(w, H, 0, 0);
    // угловые пилястры
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) g.add(block(0.3, P.upper ? STOREY + H - 0.2 : H, 0.3, M.trim, sx * (P.W / 2), 0, sz * (P.D / 2)));

    let top = H;
    let upperBox = null;
    if (P.upper) {
      // перекрытие с проёмом под лестницу
      const s = P.stairs, hx1 = s.x - s.w / 2 - 0.05, hx2 = s.x + s.w / 2 + 0.05, hz1 = s.z - s.run / 2, hz2 = s.z + s.run / 2;
      const slab = (x1, x2, z1, z2) => g.add(box(x2 - x1, 0.2, z2 - z1, M.slab, (x1 + x2) / 2, H + 0.1, (z1 + z2) / 2));
      slab(-P.W / 2, hx1, -P.D / 2, P.D / 2); slab(hx1, P.W / 2, -P.D / 2, hz1); slab(hx1, P.W / 2, hz2, P.D / 2); slab(hx2, P.W / 2, hz1, hz2);
      g.add(box(hx1 + P.W / 2 - 0.2, 0.01, P.D - 0.2, M.wood, (hx1 - P.W / 2) / 2 + 0.1, STOREY + 0.005, 0, { cast: false }));
      g.add(box(P.W / 2 - hx1 - 0.2, 0.01, P.D / 2 + hz1 - 0.2, M.wood, (hx1 + P.W / 2) / 2, STOREY + 0.005, (hz1 - P.D / 2) / 2, { cast: false }));
      g.add(box(P.W / 2 - hx1 - 0.2, 0.01, P.D / 2 - hz2 - 0.2, M.wood, (hx1 + P.W / 2) / 2, STOREY + 0.005, (hz2 + P.D / 2) / 2, { cast: false }));
      // межэтажный пояс снаружи
      for (const [w, d, px, pz] of [[P.W + 0.3, 0.3, 0, P.D / 2], [P.W + 0.3, 0.3, 0, -P.D / 2], [0.3, P.D + 0.3, P.W / 2, 0], [0.3, P.D + 0.3, -P.W / 2, 0]]) g.add(block(w, 0.22, d, M.trim, px, H, pz));
      for (const w of P.upperWalls) wallRun(w, H - 0.2, STOREY, 1);
      // лестница и перила второго этажа
      const st = F.stairs(s.w, s.run, STOREY, 24);
      st.traverse((o) => { if (o.material) o.material = M.wood; });
      st.position.set(s.x, 0, s.z); g.add(st);
      g.add(block(0.05, 0.9, s.run, M.trim, hx1 - 0.03, STOREY, s.z));
      g.add(block(s.w + 0.1, 0.9, 0.05, M.trim, s.x, STOREY, hz2 + 0.03));
      rect(hx1, hz1, hx2, hz2 - 0.2, 0); // под лестницу не пройти
      rect(hx1 - 0.1, hz1 + 0.6, hx2, hz2 + 0.1, 1); // проём на втором этаже
      top = STOREY + H - 0.2;
      upperBox = { stairs: { bottom: { x: x + s.x, z: z + hz2 + 0.9 }, top: { x: x + s.x, z: z + hz1 - 0.8 } } };
    }

    // двускатная крыша вдоль x, свесы, конёк, труба
    const over = 0.45;
    const shape = new THREE.Shape();
    shape.moveTo(-P.D / 2 - over, 0); shape.lineTo(P.D / 2 + over, 0); shape.lineTo(0, P.roofH); shape.lineTo(-P.D / 2 - over, 0);
    const roofGeo = new THREE.ExtrudeGeometry(shape, { depth: P.W + over * 2, bevelEnabled: false });
    roofGeo.translate(0, 0, -(P.W + over * 2) / 2);
    const roof = new THREE.Mesh(roofGeo, M.roof); roof.rotation.y = Math.PI / 2; roof.position.y = top; roof.castShadow = true; roof.receiveShadow = true;
    g.add(roof);
    g.add(box(P.W + over * 2 + 0.1, 0.14, 0.18, M.trim, 0, top + P.roofH, 0));
    for (const sz of [-1, 1]) g.add(box(P.W + over * 2, 0.16, 0.12, M.trim, 0, top + 0.02, sz * (P.D / 2 + over)));
    if (P.chimney) g.add(block(0.8, P.roofH + 0.9, 0.8, mat(0x9a3412), -P.W / 2 + 1.6, top, -P.D / 4));

    // крыльцо, дорожка и кусты у входа
    const dx = P.door.x;
    g.add(block(1.8, 0.14, 0.9, mat(0xa8a29e), dx, 0, P.D / 2 + 0.55));
    const pathLen = 7 - P.D / 2 - 1.0;
    if (pathLen > 0.2) g.add(box(1.2, 0.02, pathLen, mat(0xd6d3d1), dx, 0.05, P.D / 2 + 1.0 + pathLen / 2, { cast: false }));
    const bush = new THREE.IcosahedronGeometry(0.55, 0);
    for (const bx of [-P.W / 2 + 0.8, P.W / 2 - 0.8]) {
      const b = new THREE.Mesh(bush, mat(0x3f9b54, { flatShading: true })); b.position.set(bx, 0.45, P.D / 2 + 0.9); b.castShadow = true; g.add(b);
    }
    // почтовый ящик с номером
    g.add(block(0.08, 1.0, 0.08, mat(0x27272a), dx + 1.6, 0, 6.5));
    g.add(block(0.4, 0.3, 0.5, M.trim, dx + 1.6, 1.0, 6.5));

    let label = null;
    if (ownerName) { label = labelSprite(ownerName, { size: 22, scale: 0.7 }); label.position.y = top + P.roofH + 1.6; g.add(label); }
    scene.add(g);
    windows.push({ material: M.glass });

    const home = {
      key, kind, x, z, W: P.W, D: P.D, plan: P, plane, group: g, rects, label, glass: M.glass,
      levels: P.upper ? 2 : 1,
      stairs: upperBox ? upperBox.stairs : null,
      door: { x: x + dx, z: z + P.D / 2 + 1.2 },
      floorY: (l) => (l > 0 && P.upper ? STOREY : 0),
      inside: (p) => Math.abs(p.x - x) < P.W / 2 && Math.abs(p.z - z) < P.D / 2,
      furn: null, upperFurn: null, furnRects: [],
      cut: null,
    };
    homes.set(key, home);
    return home;
  }

  function dropFurniture(home) {
    for (const grp of [home.furn, home.upperFurn]) if (grp) { home.group.remove(grp); disposeGroup(grp); }
    home.furn = null; home.upperFurn = null;
    for (const r of home.furnRects) { const i = walls.indexOf(r); if (i >= 0) walls.splice(i, 1); }
    home.furnRects = [];
  }

  function furnish(home) {
    const P = home.plan;
    home.furn = new THREE.Group(); home.furn.position.y = 0.04;
    const r0 = F.arrange(home.furn, P.furniture(), { ox: home.x, oz: home.z });
    for (const r of r0) { r.lv = 0; r.house = home.key; walls.push(r); home.furnRects.push(r); }
    home.group.add(home.furn);
    if (P.upperFurniture) {
      home.upperFurn = new THREE.Group(); home.upperFurn.position.y = STOREY + 0.01;
      home.upperFurn.visible = home.cut === 1;
      const r1 = F.arrange(home.upperFurn, P.upperFurniture(), { ox: home.x, oz: home.z });
      for (const r of r1) { r.lv = 1; r.house = home.key; walls.push(r); home.furnRects.push(r); }
      home.group.add(home.upperFurn);
    }
  }

  function remove(key) {
    const home = homes.get(key);
    if (!home) return;
    dropFurniture(home);
    scene.remove(home.group);
    disposeGroup(home.group);
    for (const r of home.rects) { const i = walls.indexOf(r); if (i >= 0) walls.splice(i, 1); }
    const wi = windows.findIndex((w) => w.material === home.glass);
    if (wi >= 0) windows.splice(wi, 1);
    homes.delete(key);
  }

  /** Дом на участке (kind null — участок пустой). Перестраивает, только если что-то поменялось */
  function place(lot, kind, ownerName) {
    const key = `${lot.x},${lot.z}`;
    const cur = homes.get(key);
    const want = kind && PLANS[kind] ? kind : null;
    if (cur && cur.kind === want && cur.owner === (ownerName || '')) return;
    if (cur) remove(key);
    if (!want) return;
    const home = build(lot, want, ownerName);
    home.owner = ownerName || '';
  }

  /** Срез дома: null — целый, 0 — первый этаж, 1 — второй */
  function setCut(home, level) {
    if (home.cut === level) return;
    home.cut = level;
    home.plane.constant = level === null ? 1e6 : home.floorY(level) + 3.2;
    if (home.label) home.label.visible = level === null;
    if (home.upperFurn) home.upperFurn.visible = level === 1;
  }

  /** Каждые полсекунды: мебель рядом с героем, срез дома, где он стоит. Возвращает этот дом или null */
  function update(pos, level) {
    let here = null;
    for (const home of homes.values()) {
      const d = Math.hypot(pos.x - home.x, pos.z - home.z);
      if (d < NEAR && !home.furn) furnish(home);
      else if (d > FAR && home.furn) dropFurniture(home);
      const inside = home.inside(pos);
      if (inside) here = home;
      setCut(home, inside ? Math.min(level, home.levels - 1) : null);
    }
    return here;
  }

  const at = (p) => { for (const home of homes.values()) if (home.inside(p)) return home; return null; };

  return { place, update, at, homes };
}
