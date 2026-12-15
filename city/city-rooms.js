// Офис проекта на своём этаже стеклянного бизнес-центра: кабинеты, переговорная, зал презентаций, зона отдыха.
// Детали строятся сразу, но показываются, только когда герой на этом этаже: так дешевле.
// Только картинка и геометрия; кто где сидит, решает office-app.js.
import { THREE, mat, texMat, box, softBlock, block, labelSprite, textPlane, disposeGroup } from './city-kit.js';
import * as F from './city-furniture.js';

const Office = window.BlockoCityOffice;
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

function cut(ctx, text, max) {
  let t = String(text || '');
  if (ctx.measureText(t).width <= max) return t;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

// Общая геометрия столов и кресел: на этаже их до 40
const G = {
  leg: new THREE.BoxGeometry(0.06, 0.72, 0.6),
  kb: new THREE.BoxGeometry(0.46, 0.025, 0.15),
  mouse: new THREE.BoxGeometry(0.06, 0.03, 0.1),
  stand: new THREE.BoxGeometry(0.06, 0.3, 0.06),
  foot: new THREE.BoxGeometry(0.26, 0.02, 0.18),
  mon: new THREE.BoxGeometry(0.82, 0.48, 0.035),
  monScr: new THREE.PlaneGeometry(0.76, 0.42),
  seat: new THREE.BoxGeometry(0.52, 0.08, 0.5),
  back: new THREE.BoxGeometry(0.5, 0.6, 0.07),
  pole: new THREE.CylinderGeometry(0.03, 0.03, 0.38, 8),
  star: new THREE.CylinderGeometry(0.3, 0.3, 0.04, 5),
  mug: new THREE.CylinderGeometry(0.045, 0.04, 0.1, 10),
  lamp: new THREE.ConeGeometry(0.1, 0.14, 10, 1, true),
};
for (const geo of Object.values(G)) geo.userData.shared = true;
const mesh = (geo, m, x, y, z, cast = true) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; return o; };

/** Рабочее место: стол, монитор, клавиатура, кресло (кресло со стороны +z, человек смотрит на −z) */
function deskSet(w, topMat, screenMat, boss) {
  const t = new THREE.Group();
  const dark = mat(0x3f3f46), metal = mat(0x71717a, { metalness: 0.5, roughness: 0.4 });
  t.add(softBlock(w, 0.05, 1.0, topMat, 0, 0.72, 0, { r: 0.02 }));
  for (const sx of [-1, 1]) t.add(mesh(G.leg, metal, sx * (w / 2 - 0.08), 0.36, 0));
  t.add(box(w - 0.2, 0.4, 0.03, dark, 0, 0.5, -0.46, { cast: false }));
  // монитор
  t.add(mesh(G.foot, dark, 0, 0.78, -0.3)); t.add(mesh(G.stand, dark, 0, 0.93, -0.3));
  t.add(mesh(G.mon, mat(0x18181b), 0, 1.25, -0.3));
  const scr = new THREE.Mesh(G.monScr, screenMat); scr.position.set(0, 1.25, -0.28); t.add(scr);
  t.add(mesh(G.kb, mat(0xe4e4e7), 0, 0.785, 0.05, false));
  t.add(mesh(G.mouse, mat(0xe4e4e7), 0.38, 0.785, 0.05, false));
  t.add(mesh(G.mug, mat(boss ? 0x1e3a8a : 0xffffff), -w / 2 + 0.25, 0.82, -0.05, false));
  if (boss) {
    t.add(mesh(G.stand, metal, w / 2 - 0.3, 0.92, -0.3));
    const lp = mesh(G.lamp, mat(0xfff1c1, { emissive: 0xfff1c1, emissiveIntensity: 0.6 }), w / 2 - 0.3, 1.1, -0.25, false); lp.rotation.x = 0.5; t.add(lp);
  }
  // кресло
  const chair = new THREE.Group(); chair.position.set(0, 0, 0.85);
  const fabric = mat(boss ? 0x1f2937 : 0x334155);
  chair.add(mesh(G.star, dark, 0, 0.04, 0)); chair.add(mesh(G.pole, metal, 0, 0.25, 0));
  chair.add(mesh(G.seat, fabric, 0, 0.48, 0)); chair.add(mesh(G.back, fabric, 0, 0.85, 0.25));
  t.add(chair);
  return { group: t, screen: scr };
}

/**
 * Рабочий этаж проекта. idx — номер этажа (0 — второй этаж), tower — {x, z} центра башни,
 * walls — общий список стен города (у стен этажа свой уровень lv).
 * План — Office.PLAN: стеклянные кабинеты по числу мест, кабинет руководителя, переговорная
 * с главным экраном, зал презентаций, зона отдыха с кухней и общим столом.
 */
export function buildRoom(scene, walls, idx, { name, seats, theme = 'light', tower }) {
  const T = Office.THEMES[theme] || Office.THEMES.light;
  const P = Office.PLAN;
  const cabins = Office.cabinsFor(seats);
  const W = Office.TOWER.W, D = Office.TOWER.D;
  const core = Office.liftCore();
  const level = idx + 1;
  const y = Office.levelY(level);
  const x = tower.x, z = tower.z;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.visible = false;
  const mine = [];
  const disposables = [];
  const wall = (cx, cz, w, d, tall) => { const r = { x1: x + cx - w / 2, z1: z + cz - d / 2, x2: x + cx + w / 2, z2: z + cz + d / 2, lv: level, room: idx }; if (tall) r.tall = true; walls.push(r); mine.push(r); };
  const rect = (x1, z1, x2, z2, tall) => wall((x1 + x2) / 2, (z1 + z2) / 2, Math.max(0.2, x2 - x1), Math.max(0.2, z2 - z1), tall);

  // ---------- пол: светлый камень в коридорах, ковролин в кабинетах, дерево в зоне отдыха ----------
  g.add(box(W - 0.6, 0.02, D - 0.6, texMat('marble', 8, 0xf1f0ee, { roughness: 0.3 }), 0, 0.01, 0, { cast: false }));
  const carpet = texMat('carpet', 6, T.carpet, { roughness: 1 });
  for (const c of cabins) g.add(box(c.x2 - c.x1 - 0.1, 0.012, c.z2 - c.z1 - 0.1, carpet, c.cx, 0.026, c.cz, { cast: false }));
  g.add(box(W - 0.8, 0.012, P.lounge.z2 - P.lounge.z1, texMat('wood', 6, 0xe8d5b5, { roughness: 0.55 }), 0, 0.026, (P.lounge.z1 + P.lounge.z2) / 2, { cast: false }));

  // ---------- стены ----------
  const GH = 2.8; // высота стеклянных перегородок
  const glass = new THREE.MeshStandardMaterial({ color: 0xdbeafe, transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide });
  const frame = mat(0x52525b, { metalness: 0.6, roughness: 0.35 });
  const panel = mat(0xfafaf9, { roughness: 0.9 });
  disposables.push(glass);
  /** Перегородка вдоль оси: стекло (или панель) с рамой; gap — проём двери {at, w} */
  function partition(x1, z1, x2, z2, { gap = null, solid = null, h = GH } = {}) {
    const alongX = Math.abs(z2 - z1) < 1e-6;
    const a1 = alongX ? x1 : z1, a2 = alongX ? x2 : z2, c = alongX ? z1 : x1;
    const parts = gap ? [[a1, gap.at - gap.w / 2], [gap.at + gap.w / 2, a2]] : [[a1, a2]];
    for (const [s1, s2] of parts) {
      const len = s2 - s1;
      if (len < 0.05) continue;
      const mid = (s1 + s2) / 2;
      const [px, pz, sw, sd] = alongX ? [mid, c, len, 0.06] : [c, mid, 0.06, len];
      const m = new THREE.Mesh(new THREE.BoxGeometry(sw, h, sd), solid || glass);
      m.position.set(px, h / 2, pz); m.renderOrder = solid ? 0 : 2; m.castShadow = !!solid; m.receiveShadow = true; g.add(m);
      g.add(box(alongX ? len : 0.09, 0.07, alongX ? 0.09 : len, frame, px, h - 0.035, pz, { cast: false }));
      g.add(box(alongX ? len : 0.09, 0.06, alongX ? 0.09 : len, frame, px, 0.03, pz, { cast: false }));
      if (alongX) rect(s1, c - 0.1, s2, c + 0.1, !!solid); else rect(c - 0.1, s1, c + 0.1, s2, !!solid);
    }
    if (gap) {
      // дверной проём: стойки и перемычка
      for (const e of [gap.at - gap.w / 2, gap.at + gap.w / 2]) g.add(alongX ? box(0.08, h, 0.1, frame, e, h / 2, c) : box(0.1, h, 0.08, frame, c, h / 2, e));
    }
  }

  // ---------- холл у лифта: название этажа напротив выхода из лифта ----------
  const plate = textPlane(`${Office.floorLabel(idx)} · ${name}`, 5.6, 0.7, { bg: hex(T.accent), color: '#ffffff' });
  plate.position.set(P.conf.x1 - 0.08, 2.2, (P.conf.z1 + P.conf.z2) / 2); plate.rotation.y = -Math.PI / 2; g.add(plate);
  g.add(F.plant(1.6).translateX(-15).translateZ(-9.2));

  // ---------- переговорная: стол, кресла, главный экран (вкладки доски) ----------
  const C = P.conf, H = P.hall;
  partition(C.x1, C.z1, C.x1, C.z2, { solid: panel, h: 3.4 });
  partition(H.x1, H.z1, H.x1, H.z2, { solid: panel, h: 3.4 });
  partition(C.x1, C.z2, C.x2, C.z2, { gap: { at: C.doorX, w: 1.4 } });
  const confRug = F.rug(8.4, 4.4, 0xcbd5e1); confRug.position.set((C.x1 + C.x2) / 2, 0.03, -11.2); g.add(confRug);
  const tableMat = texMat('wood', 1, 0x8a5a36, { roughness: 0.4 });
  g.add(softBlock(6.2, 0.06, 1.7, tableMat, (C.x1 + C.x2) / 2, 0.74, -11.2, { r: 0.03 }));
  g.add(box(5.4, 0.7, 0.9, mat(0x3f3f46), (C.x1 + C.x2) / 2, 0.36, -11.2, { cast: false }));
  rect((C.x1 + C.x2) / 2 - 3.1, -12.05, (C.x1 + C.x2) / 2 + 3.1, -10.35);
  for (let k = 0; k < 4; k++) for (const sd of [-1, 1]) {
    const ch = F.armchair(0x334155); ch.scale.setScalar(0.55);
    ch.position.set((C.x1 + C.x2) / 2 - 2.25 + k * 1.5, 0.03, -11.2 + sd * 1.25); ch.rotation.y = sd < 0 ? 0 : Math.PI; g.add(ch);
  }
  const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 512;
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const scrW = 6.25, scrH = 2.5, scrX = C.doorX, wz = C.z1 + 0.05;
  g.add(box(scrW + 0.24, scrH + 0.24, 0.1, mat(0x18181b), scrX, 2.1, wz + 0.05));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(scrW, scrH), new THREE.MeshBasicMaterial({ map: tex }));
  screen.position.set(scrX, 2.1, wz + 0.11); g.add(screen);
  const confSign = textPlane('Переговорная', 1.6, 0.34, { bg: '#ffffff', color: '#1e3a8a', px: 220 });
  confSign.position.set(C.doorX + 1.6, 2.35, C.z2 + 0.05); g.add(confSign);

  // ---------- зал презентаций: тёмные стены, ряды кресел, большой экран ----------
  const dark = mat(0x1f2937, { roughness: 0.9 });
  partition(H.x1, H.z2, H.x2, H.z2, { gap: { at: H.doorX, w: 1.4 }, solid: dark, h: 3.4 });
  g.add(box(H.x2 - H.x1 - 0.2, 0.012, H.z2 - H.z1 - 0.2, mat(0x312e81, { roughness: 1 }), (H.x1 + H.x2) / 2, 0.03, (H.z1 + H.z2) / 2, { cast: false }));
  const hallCanvas = document.createElement('canvas'); hallCanvas.width = 1280; hallCanvas.height = 640;
  const hallTex = new THREE.CanvasTexture(hallCanvas); hallTex.colorSpace = THREE.SRGBColorSpace;
  const hctx = hallCanvas.getContext('2d');
  hctx.fillStyle = '#0f172a'; hctx.fillRect(0, 0, 1280, 640);
  hctx.fillStyle = '#93c5fd'; hctx.font = '700 64px Inter, system-ui, sans-serif'; hctx.textAlign = 'center'; hctx.textBaseline = 'middle';
  hctx.fillText('Зал презентаций', 640, 300);
  hctx.fillStyle = '#64748b'; hctx.font = '500 34px Inter, system-ui, sans-serif'; hctx.fillText(name, 640, 380);
  hallTex.needsUpdate = true;
  g.add(box(7.4, 3.9, 0.1, mat(0x0b0b0f), (H.x1 + H.x2) / 2, 2.25, H.z1 + 0.1));
  const hallScreen = new THREE.Mesh(new THREE.PlaneGeometry(7.2, 3.6), new THREE.MeshBasicMaterial({ map: hallTex }));
  hallScreen.position.set((H.x1 + H.x2) / 2, 2.25, H.z1 + 0.16); g.add(hallScreen);
  for (let row = 0; row < 3; row++) for (let k = 0; k < 5; k++) {
    const ch = F.armchair(0x7f1d1d); ch.scale.setScalar(0.5);
    ch.position.set(H.x1 + 2.2 + k * 1.8, 0.03, -12 + row * 1.0); ch.rotation.y = Math.PI; g.add(ch);
  }
  rect(H.x1 + 1.6, -12.35, H.x2 - 1.4, -9.7);
  const hallSign = textPlane('Зал презентаций', 2, 0.34, { bg: '#1e1b4b', color: '#e0e7ff', px: 220 });
  hallSign.position.set(H.doorX + 1.9, 2.35, H.z2 + 0.08); g.add(hallSign);

  // ---------- кабинеты ----------
  const starts = new Set(cabins.map((c) => `${c.row}:${c.x1.toFixed(2)}`));
  const topMat = texMat('wood', 1, T.desk, { roughness: 0.45 }), bossMat = texMat('wood', 1, 0x8a5a36, { roughness: 0.4 });
  const plants = [1.1, 1.3, 1.2];
  const desks = cabins.map((c) => {
    // стена с дверью — стекло, дальняя — панель (у соседних рядов она общая)
    const doorZ = c.door.z, backZ = c.door.side === 'n' ? c.z2 : c.z1;
    partition(c.x1, doorZ, c.x2, doorZ, { gap: { at: c.door.x, w: 1.1 } });
    partition(c.x1, backZ, c.x2, backZ, { solid: panel });
    partition(c.x1, c.z1, c.x1, c.z2);
    if (!starts.has(`${c.row}:${c.x2.toFixed(2)}`)) partition(c.x2, c.z1, c.x2, c.z2);
    // стол лицом от двери, растение в углу
    const screenMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x3b82f6, emissiveIntensity: 0.08, roughness: 0.3 });
    const set = deskSet(c.desk.w, c.boss ? bossMat : topMat, screenMat, c.boss);
    set.group.position.set(c.desk.x, 0, c.desk.z); set.group.rotation.y = c.desk.rot; g.add(set.group);
    rect(c.desk.x - c.desk.w / 2, c.desk.z - 0.55, c.desk.x + c.desk.w / 2, c.desk.z + 0.55);
    const pz = c.door.side === 'n' ? c.z2 - 0.45 : c.z1 + 0.45;
    g.add(F.plant(plants[c.i % 3]).translateX(c.x1 + 0.45).translateZ(pz));
    if (c.boss) {
      const shelf = F.bookshelf(1.4); shelf.position.set(c.x1 + 1.6, 0.03, pz); shelf.rotation.y = c.door.side === 'n' ? Math.PI : 0; g.add(shelf);
      const sofa = F.sofa(0x1e3a8a, 1.8); sofa.position.set(c.x1 + 0.55, 0.03, c.cz - 0.2); sofa.rotation.y = Math.PI / 2; g.add(sofa);
      rect(c.x1 + 0.1, c.cz - 1.1, c.x1 + 1.0, c.cz + 0.7);
    }
    // табличка на двери со стороны коридора
    const dc = document.createElement('canvas'); dc.width = 512; dc.height = 128;
    const dt = new THREE.CanvasTexture(dc); dt.colorSpace = THREE.SRGBColorSpace; dt.anisotropy = 4;
    const doorPlate = new THREE.Mesh(new THREE.PlaneGeometry(1.5, 0.375), new THREE.MeshBasicMaterial({ map: dt }));
    const out = c.door.side === 'n' ? -1 : 1;
    doorPlate.position.set(c.door.x, GH + 0.25, doorZ + out * 0.05); doorPlate.rotation.y = out < 0 ? Math.PI : 0; g.add(doorPlate);
    g.add(box(1.56, 0.42, 0.03, frame, c.door.x, GH + 0.25, doorZ, { cast: false }));
    disposables.push(dt);
    const route = Office.routeTo(c).map((pt) => ({ x: x + pt.x, z: z + pt.z }));
    const mz = c.desk.z + (c.desk.rot ? 0.3 : -0.3);
    return {
      i: c.i, boss: c.boss, x: x + c.desk.x, z: z + c.desk.z, y,
      sit: { x: x + c.sit.x, z: z + c.sit.z }, seat: { x: x + c.sit.x, z: z + c.sit.z }, rot: c.rot,
      tagAt: { x: x + c.desk.x, z: z + mz }, door: { x: x + c.door.x, z: z + doorZ }, route,
      screen: screenMat, busy: false, tag: null, group: set.group, plate: { canvas: dc, tex: dt, key: '' },
    };
  });

  function drawDoor(d, who, status, tone) {
    const key = `${who}|${status}|${tone}`;
    if (d.plate.key === key) return;
    d.plate.key = key;
    const ctx = d.plate.canvas.getContext('2d');
    ctx.fillStyle = d.boss ? '#1e3a8a' : '#ffffff'; ctx.fillRect(0, 0, 512, 128);
    const dot = { on: '#22c55e', call: '#ef4444', dnd: '#f59e0b', off: '#a1a1aa' }[tone] || '#a1a1aa';
    ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillStyle = d.boss ? '#ffffff' : '#18181b'; ctx.font = '700 40px Inter, system-ui, sans-serif';
    ctx.fillText(cut(ctx, who, 470), 24, 42);
    ctx.fillStyle = dot; ctx.beginPath(); ctx.arc(36, 94, 11, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = d.boss ? '#c7d2fe' : '#52525b'; ctx.font = '600 32px Inter, system-ui, sans-serif';
    ctx.fillText(cut(ctx, status, 420), 58, 95);
    d.plate.tex.needsUpdate = true;
  }
  for (const d of desks) drawDoor(d, d.boss ? 'Руководитель' : 'Свободный кабинет', d.boss ? 'Кабинет руководителя' : 'Можно занять', 'off');

  // ---------- зона отдыха: диваны, кухня, общий стол для тех, кому не хватило кабинета ----------
  const L = P.lounge, front = L.z2 - 1.6;
  const loungeRects = F.arrange(g, [
    [F.rug(7, 3.4, 0xd6d3d1), -9, front - 0.6, 0, false],
    [F.sofa(0x475569, 2.6), -9, front, Math.PI], [F.armchair(T.accent), -12.2, front - 1.4, Math.PI / 2], [F.armchair(T.accent), -5.8, front - 1.4, -Math.PI / 2],
    [F.coffeeTable(1.2, 0.6), -9, front - 1.5], [F.plant(1.8), -W / 2 + 0.8, D / 2 - 0.8], [F.plant(1.5), W / 2 - 0.8, D / 2 - 0.8],
    [F.fridge(), 8.6, D / 2 - 0.7, Math.PI], [F.kitchen(2.8), 11.2, D / 2 - 0.7, Math.PI],
    [F.floorLamp(), -14.6, L.z1 + 1.2],
  ], { ox: x, oz: z });
  for (const r of loungeRects) { r.lv = level; r.room = idx; walls.push(r); mine.push(r); }
  const tbl = new THREE.Group(); tbl.position.set(P.table.x, 0.03, P.table.z); g.add(tbl);
  tbl.add(softBlock(5.4, 0.06, 1.3, topMat, 0, 0.74, 0, { r: 0.03 }));
  for (const sx of [-1, 1]) tbl.add(box(0.08, 0.72, 1.0, mat(0x71717a, { metalness: 0.5 }), sx * 2.5, 0.36, 0));
  for (const sp of Office.tableSeats(8)) { const ch = F.chair(0x334155); ch.position.set(sp.x - P.table.x, 0, (sp.z - P.table.z) * 1.05); ch.rotation.y = sp.rot; tbl.add(ch); }
  rect(P.table.x - 2.7, P.table.z - 0.65, P.table.x + 2.7, P.table.z + 0.65);
  const lsign = textPlane('Зона отдыха', 2.2, 0.4, { bg: '#ffffff', color: '#1e3a8a', px: 200 });
  lsign.position.set(-9, 2.6, D / 2 - 0.3); lsign.rotation.y = Math.PI; g.add(lsign);

  scene.add(g);

  function drawBoard(columns, cards) {
    const ctx = canvas.getContext('2d');
    const Wc = canvas.width, Hc = canvas.height;
    ctx.fillStyle = '#f4f4f5'; ctx.fillRect(0, 0, Wc, Hc);
    const cols = columns.slice(0, 6);
    if (!cols.length) {
      ctx.fillStyle = '#71717a'; ctx.font = '500 36px Inter, system-ui, sans-serif'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText('На этой вкладке пока нет колонок', Wc / 2, Hc / 2);
    }
    const gap = 14, cw = (Wc - gap * (cols.length + 1)) / Math.max(1, cols.length);
    cols.forEach((col, i) => {
      const cx = gap + i * (cw + gap);
      const list = cards.filter((c) => String(c.columnId) === String(col.id) && !c.archived).sort((a, b) => (a.order || 0) - (b.order || 0));
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(cx, gap, cw, Hc - gap * 2, 14); ctx.fill();
      ctx.fillStyle = '#18181b'; ctx.font = '700 25px Inter, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(cut(ctx, `${col.name || 'Колонка'} · ${list.length}`, cw - 24), cx + 12, gap + 26);
      const show = list.slice(0, 7);
      show.forEach((c, k) => {
        const yy = gap + 52 + k * 56;
        ctx.fillStyle = '#eff6ff'; ctx.beginPath(); ctx.roundRect(cx + 8, yy, cw - 16, 48, 10); ctx.fill();
        ctx.fillStyle = '#27272a'; ctx.font = '500 20px Inter, system-ui, sans-serif';
        ctx.fillText(cut(ctx, c.title || 'Без названия', cw - 36), cx + 18, yy + 24);
      });
      if (list.length > show.length) { ctx.fillStyle = '#71717a'; ctx.font = '500 19px Inter, system-ui, sans-serif'; ctx.fillText(`и ещё ${list.length - show.length}`, cx + 14, gap + 52 + show.length * 56 + 16); }
    });
    if (columns.length > cols.length) { ctx.fillStyle = '#71717a'; ctx.font = '500 19px Inter, system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.fillText(`ещё колонок: ${columns.length - cols.length}`, Wc - 18, Hc - 8); }
    tex.needsUpdate = true;
  }
  drawBoard([], []);

  return {
    idx, level, y, x, z, W, D, desks, name, canvas, plan: P,
    elevator: { x: x + core.exit.x, z: z + core.exit.z },
    // восточный проход между коридорами
    aisleX: x + P.aisleX,
    corridorZ: z + core.exit.z,
    // где встать, чтобы смотреть на главный экран переговорной
    screenSpot: { x: x + scrX, z: z + C.z2 - 0.9 },
    conf: { x: x + (C.x1 + C.x2) / 2, z: z + (C.z1 + C.z2) / 2 },
    hall: { x: x + (H.x1 + H.x2) / 2, z: z + (H.z1 + H.z2) / 2, door: { x: x + H.doorX, z: z + H.z2 } },
    /** Места за общим столом (мировые координаты) и путь к ним */
    tableSeats: (n) => Office.tableSeats(n).map((sp) => ({ x: x + sp.x, z: z + sp.z, rot: sp.rot, route: Office.routeToTable(sp).map((pt) => ({ x: x + pt.x, z: z + pt.z })) })),
    drawBoard, drawDoor,
    setVisible(on) { g.visible = !!on; },
    dispose() {
      scene.remove(g);
      disposeGroup(g);
      tex.dispose(); hallTex.dispose();
      for (const m of disposables) m.dispose();
      for (const d of desks) d.screen.dispose();
      for (const r of mine) { const i = walls.indexOf(r); if (i >= 0) walls.splice(i, 1); }
    },
  };
}
