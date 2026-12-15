// Офис проекта на этаже стеклянного бизнес-центра (второй этаж, над ресепшеном).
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
 * Комната этажа. idx — номер вкладки (0 — второй этаж), tower — {x, z} центра башни,
 * walls — общий список стен города (у стен этажа свой уровень lv).
 * Возвращает { idx, level, y, x, z, W, D, desks, elevator, drawBoard(columns, cards), setVisible(on), dispose() }.
 */
export function buildRoom(scene, walls, idx, { name, seats, theme = 'light', tower }) {
  const T = Office.THEMES[theme] || Office.THEMES.light;
  const grid = Office.deskGrid(seats);
  const { W, D } = grid;
  const core = Office.liftCore();
  const level = idx + 1;
  const y = Office.levelY(level);
  const x = tower.x, z = tower.z;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.visible = false;
  const mine = [];
  const wall = (cx, cz, w, d, tall) => { const r = { x1: x + cx - w / 2, z1: z + cz - d / 2, x2: x + cx + w / 2, z2: z + cz + d / 2, lv: level, room: idx }; if (tall) r.tall = true; walls.push(r); mine.push(r); };

  // пол: ковролин рабочей зоны и светлая полоса у окон
  g.add(box(W - 0.6, 0.02, D - 0.6, mat(0xe7e5e4, { roughness: 0.6 }), 0, 0.01, 0, { cast: false }));
  g.add(box(W - 3, 0.012, D - 9, texMat('carpet', 10, T.carpet, { roughness: 1 }), 0.8, 0.026, -2.4, { cast: false }));

  // стена с экраном доски и названием этажа (от лифта до восточного окна)
  const wx1 = core.x2 + 0.3, wx2 = W / 2 - 0.4, wz = -D / 2 + 0.5;
  const wallW = wx2 - wx1, wallCx = (wx1 + wx2) / 2;
  g.add(block(wallW, 4.5, 0.25, mat(T.wall), wallCx, 0, wz)); // стены в полтора раза выше
  g.add(block(wallW, 0.12, 0.27, mat(T.accent), wallCx, 0, wz));
  wall(wallCx, wz, wallW, 0.4, true);
  const plate = textPlane(`${Office.floorLabel(idx)} · ${name}`, 7.2, 0.8, { bg: hex(T.accent), color: '#ffffff' });
  plate.position.set(wx1 + 4.3, 3.6, wz + 0.14); g.add(plate);
  const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 512;
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  const scrW = 6.25, scrH = 2.5, scrX = wx1 + 13;
  g.add(box(scrW + 0.24, scrH + 0.24, 0.1, mat(0x18181b), scrX, 2.0, wz + 0.17));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(scrW, scrH), new THREE.MeshBasicMaterial({ map: tex }));
  screen.position.set(scrX, 2.0, wz + 0.225); g.add(screen);
  g.add(F.plant(1.6).translateX(wx1 + 8.6).translateZ(wz + 0.6));
  g.add(F.plant(1.6).translateX(wx2 - 0.6).translateZ(wz + 0.6));

  // столы: первый — руководителя
  const topMat = texMat('wood', 1, T.desk, { roughness: 0.45 }), bossMat = texMat('wood', 1, 0x8a5a36, { roughness: 0.4 });
  const desks = grid.spots.map((sp, i) => {
    const w = sp.boss ? Office.DESK.bossW : Office.DESK.w;
    const screenMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x3b82f6, emissiveIntensity: 0.08, roughness: 0.3 });
    const set = deskSet(w, sp.boss ? bossMat : topMat, screenMat, sp.boss);
    set.group.position.set(sp.dx, 0, sp.dz);
    g.add(set.group);
    if (sp.boss) {
      // табличка на столе вместо надписи в воздухе: не налезает на имена и задачи
      const plate = textPlane('Руководитель', 0.62, 0.13, { bg: '#1e3a8a', color: '#ffffff', px: 600, weight: 600 });
      plate.rotation.x = -0.35; plate.position.set(sp.dx - w / 2 + 0.5, 0.89, sp.dz + 0.42); g.add(plate);
      g.add(block(0.64, 0.04, 0.06, mat(0x172554), sp.dx - w / 2 + 0.5, 0.77, sp.dz + 0.44));
    }
    wall(sp.dx, sp.dz - 0.05, w, Office.DESK.d);
    return { i, boss: sp.boss, x: x + sp.dx, z: z + sp.dz, y, seat: { x: x + sp.dx, z: z + sp.dz + Office.DESK.seat }, screen: screenMat, busy: false, tag: null, group: set.group };
  });

  // зона отдыха у окон: диван, кресла, столик, растения, кулер
  const front = D / 2 - 2.2;
  const loungeRects = F.arrange(g, [
    [F.rug(7, 3.4, 0xd6d3d1), -7, front - 0.6, 0, false],
    [F.sofa(0x475569, 2.6), -7, front, Math.PI], [F.armchair(T.accent), -10.2, front - 1.4, Math.PI / 2], [F.armchair(T.accent), -3.8, front - 1.4, -Math.PI / 2],
    [F.coffeeTable(1.2, 0.6), -7, front - 1.5], [F.plant(1.8), -W / 2 + 0.8, D / 2 - 0.8], [F.plant(1.5), W / 2 - 0.8, D / 2 - 0.8],
    [F.fridge(), 4, D / 2 - 0.7, Math.PI], [F.kitchen(2.4), 6.2, D / 2 - 0.7, Math.PI],
  ], { ox: x, oz: z });
  for (const r of loungeRects) { r.lv = level; r.room = idx; walls.push(r); mine.push(r); }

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
    idx, level, y, x, z, W, D, desks, name, canvas,
    elevator: { x: x + core.exit.x, z: z + core.exit.z },
    // по проходу у восточного окна: мимо столов
    aisleX: x + W / 2 - 1.3,
    corridorZ: z + core.exit.z,
    // где встать, чтобы смотреть на большой экран
    screenSpot: { x: x + scrX, z: z + wz + 2.2 },
    drawBoard,
    setVisible(on) { g.visible = !!on; },
    dispose() {
      scene.remove(g);
      disposeGroup(g);
      tex.dispose();
      for (const d of desks) d.screen.dispose();
      for (const r of mine) { const i = walls.indexOf(r); if (i >= 0) walls.splice(i, 1); }
    },
  };
}
