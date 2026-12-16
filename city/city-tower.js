// Бизнес-центр «Blocko Office»: полностью стеклянная офисная башня.
// Первый этаж — лобби с ресепшеном, лифт в дальнем углу; второй этаж, над ресепшеном, — офис проекта.
// Остальные этажи «сдаются в аренду».
// Когда герой внутри, всё выше его этажа срезается плоскостью — видно этаж, где он стоит.
// Офис на этаже строит city-rooms.js; здесь корпус, лобби, лифт и столкновения.
import { THREE, mat, texMat, clipMat, box, block, labelSprite, textPlane } from './city-kit.js';
import * as F from './city-furniture.js';
import { makePerson } from './city-person.js';

const Office = window.BlockoCityOffice;
const { H1, FH, SLAB } = Office.TOWER;
const DOOR_W = 6; // вход с юга, к дороге

const C = { glass: 0x93c5fd, frame: 0x334155, slab: 0xe4e4e7, core: 0xf4f4f5, accent: 0x2563eb, marble: 0xf1f0ee, dark: 0x27272a };

/** Картинка стекла: голубая полупрозрачная панель, тонкие рамы и полоса перекрытия снизу */
function glassTexture({ band = 0.12, transom = 0 } = {}) {
  const c = document.createElement('canvas'); c.width = 128; c.height = 256;
  const ctx = c.getContext('2d');
  const g = ctx.createLinearGradient(0, 0, 128, 256);
  g.addColorStop(0, 'rgba(191,219,254,0.42)'); g.addColorStop(0.55, 'rgba(147,197,253,0.30)'); g.addColorStop(1, 'rgba(96,165,250,0.40)');
  ctx.fillStyle = g; ctx.fillRect(0, 0, 128, 256);
  // блик
  ctx.fillStyle = 'rgba(255,255,255,0.18)';
  ctx.beginPath(); ctx.moveTo(18, 256); ctx.lineTo(58, 256); ctx.lineTo(110, 0); ctx.lineTo(70, 0); ctx.fill();
  ctx.fillStyle = 'rgba(30,41,59,0.95)';
  ctx.fillRect(0, 0, 5, 256); ctx.fillRect(123, 0, 5, 256);
  if (band) ctx.fillRect(0, 256 - 256 * band, 128, 256 * band);
  ctx.fillRect(0, 0, 128, 4);
  if (transom) ctx.fillRect(0, 256 * (1 - transom) - 2, 128, 4);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  return t;
}

function glassPlane(w, h, material, repU, repV) {
  const geo = new THREE.PlaneGeometry(w, h);
  const uv = geo.attributes.uv;
  for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) * repU, uv.getY(i) * repV);
  const m = new THREE.Mesh(geo, material);
  m.renderOrder = 2;
  return m;
}

/**
 * Башня в точке (x, z). walls — общие стены города (у стен башни есть уровень lv), windows — что светится ночью.
 * W, D — размер здания: растёт, когда кабинетам команды не хватает места (Office.officeSize).
 * Возвращает { x, z, W, D, plane, door, reception, elevator, inside(p), exit(p), setFloors(list), setCut(y), levels(), dispose() }.
 */
export function buildTower(scene, { x, z, walls, windows, W = Office.TOWER.W, D = Office.TOWER.D }) {
  const plane = new THREE.Plane(new THREE.Vector3(0, -1, 0), 1e6);
  const g = new THREE.Group();
  g.position.set(x, 0, z);
  scene.add(g);
  const core = Office.liftCore(W, D);
  const own = []; // свои стены: убрать при перестройке здания
  const cm = (color, extra) => clipMat(plane, color, extra);
  const M = {
    slab: cm(C.slab), core: cm(C.core), frame: cm(C.frame, { metalness: 0.5, roughness: 0.35 }), accent: cm(C.accent),
    lift: cm(0xcbd5e1, { metalness: 0.75, roughness: 0.25 }), roof: cm(0x71717a), column: cm(0xf8fafc),
  };
  const upperTex = glassTexture({ band: SLAB / FH + 0.03 });
  const lobbyTex = glassTexture({ band: 0.03, transom: 0.22 });
  const glassMat = (tex) => new THREE.MeshStandardMaterial({
    map: tex, transparent: true, depthWrite: false, side: THREE.DoubleSide, roughness: 0.08, metalness: 0.35,
    clippingPlanes: [plane], clipShadows: true,
  });
  const upperGlass = glassMat(upperTex), lobbyGlass = glassMat(lobbyTex);
  const wallRect = (cx, cz, w, d, lv, list) => { const r = { x1: x + cx - w / 2, z1: z + cz - d / 2, x2: x + cx + w / 2, z2: z + cz + d / 2, lv }; walls.push(r); (list || own).push(r); return r; };
  // высокая стена: камера к ней подходит, а не смотрит сквозь неё
  const tallRect = (...a) => { const r = wallRect(...a); r.tall = true; return r; };

  // ---------- лобби (уровень 0) ----------
  const lobby = new THREE.Group(); g.add(lobby);
  const floorMat = texMat('marble', 6, C.marble, { roughness: 0.22, metalness: 0.05 });
  lobby.add(box(W, 0.04, D, floorMat, 0, 0.02, 0, { cast: false }));
  // плитка: тонкие швы
  for (let i = -W / 2 + 4; i < W / 2; i += 4) lobby.add(box(0.03, 0.005, D, mat(0xd6d3d1), i, 0.042, 0, { cast: false }));
  for (let i = -D / 2 + 4; i < D / 2; i += 4) lobby.add(box(W, 0.005, 0.03, mat(0xd6d3d1), 0, 0.042, i, { cast: false }));
  // стеклянные стены лобби с проёмом входа
  const lobbyH = H1;
  const side = (w, px, pz, rotY) => { const m = glassPlane(w, lobbyH, lobbyGlass, w / 2.4, 1); m.position.set(px, lobbyH / 2, pz); m.rotation.y = rotY; lobby.add(m); };
  side(W, 0, -D / 2, 0); side(D, -W / 2, 0, Math.PI / 2); side(D, W / 2, 0, Math.PI / 2);
  const sw = (W - DOOR_W) / 2;
  side(sw, -(DOOR_W / 2 + sw / 2), D / 2, 0); side(sw, DOOR_W / 2 + sw / 2, D / 2, 0);
  // вход: рама, раздвинутые стеклянные двери, козырёк с вывеской, коврик
  for (const sx of [-1, 1]) {
    lobby.add(block(0.25, 4.3, 0.3, M.frame, sx * (DOOR_W / 2), 0, D / 2));
    const leaf = glassPlane(1.5, 4.1, lobbyGlass, 0.6, 1); leaf.position.set(sx * (DOOR_W / 2 - 0.2), 2.1, D / 2 - 0.25); lobby.add(leaf);
  }
  lobby.add(block(DOOR_W + 0.25, 0.3, 0.3, M.frame, 0, 4.3, D / 2));
  const canopy = block(DOOR_W + 4, 0.35, 3.4, mat(0xf8fafc), 0, 5.0, D / 2 + 1.7); lobby.add(canopy);
  lobby.add(block(DOOR_W + 4.1, 0.12, 3.5, mat(C.accent), 0, 4.95, D / 2 + 1.7));
  for (const sx of [-1, 1]) lobby.add(block(0.18, 5.0, 0.18, mat(C.frame, { metalness: 0.5, roughness: 0.35 }), sx * (DOOR_W / 2 + 1.8), 0, D / 2 + 3.2));
  const sign = textPlane('Blocko Office', 6, 0.9, { bg: '#2563eb', color: '#ffffff' });
  sign.position.set(0, 5.85, D / 2 + 3.43); lobby.add(sign);
  lobby.add(box(DOOR_W - 0.5, 0.02, 2.4, mat(0x3f3f46, { roughness: 1 }), 0, 0.01, D / 2 + 1.4, { cast: false }));

  // ресепшен: стойка буквой Г, стена с логотипом, сотрудник
  const recX = 7, recZ = 8;
  const deskTop = mat(0xfafafa, { roughness: 0.3 });
  lobby.add(block(6, 1.05, 1.0, mat(C.accent), recX, 0, recZ));
  lobby.add(block(6.2, 0.06, 1.2, deskTop, recX, 1.05, recZ - 0.05));
  lobby.add(block(1.0, 1.05, 2.4, mat(C.accent), recX + 3.5, 0, recZ - 0.7));
  lobby.add(block(1.2, 0.06, 2.6, deskTop, recX + 3.5, 1.05, recZ - 0.7));
  lobby.add(block(5.8, 0.02, 0.6, mat(0x1d4ed8), recX, 0.75, recZ + 0.51));
  const monitor = block(0.7, 0.45, 0.05, mat(0x0f172a, { emissive: 0x3b82f6, emissiveIntensity: 0.4 }), recX - 1.2, 1.25, recZ - 0.2); lobby.add(monitor);
  const backWall = block(7.5, 4.4, 0.3, mat(0xf8fafc), recX, 0, recZ - 2.6); lobby.add(backWall);
  const logo = textPlane('Blocko Office', 5.2, 1.0, { bg: '#2563eb', color: '#ffffff' }); logo.position.set(recX, 2.9, recZ - 2.44); lobby.add(logo);
  const recSign = textPlane('Ресепшен', 2.8, 0.55, { bg: '#ffffff', color: '#1e3a8a' }); recSign.position.set(recX, 1.35, recZ - 2.44); lobby.add(recSign);
  const clerk = makePerson('reception-blocko', null, [1, 2, 1, 4, 1, 2, 1, 0]);
  clerk.position.set(recX - 0.6, 0, recZ - 1.2); lobby.add(clerk);
  wallRect(recX, recZ, 6.2, 1.2, 0); wallRect(recX + 3.5, recZ - 0.7, 1.2, 2.6, 0); tallRect(recX, recZ - 2.6, 7.5, 0.4, 0);

  // зона ожидания: диваны, кресла, столик, растения, торшеры
  const rug = F.rug(8, 6, 0xcbd5e1); rug.position.set(-9, 0.04, 4); lobby.add(rug);
  const lounge = new THREE.Group(); lounge.position.y = 0.04; lobby.add(lounge);
  const loungeRects = F.arrange(lounge, [
    [F.sofa(0x475569, 2.8), -12.4, 4, Math.PI / 2], [F.armchair(0x2563eb), -5.8, 2.6, -Math.PI / 2], [F.armchair(0x2563eb), -5.8, 5.4, -Math.PI / 2],
    [F.coffeeTable(1.4, 0.8), -9, 4, Math.PI / 2], [F.floorLamp(), -12.8, 1.6], [F.floorLamp(), -12.8, 6.4],
    [F.plant(1.6), -15.2, -1], [F.plant(1.8), -15.2, 9], [F.plant(1.6), 15.2, -1], [F.plant(1.8), 15.2, 12.5],
    [F.plant(1.4), -3.6, 14.2], [F.plant(1.4), 3.6, 14.2],
  ], { ox: x, oz: z });
  for (const r of loungeRects) { r.lv = 0; walls.push(r); own.push(r); }

  // скамья ожидания у лифта и табло этажей
  const benchX = core.cx + 10.6, benchZ = core.cz + 6.4;
  const bench = F.sofa(0x64748b, 2.4); bench.position.set(benchX, 0.04, benchZ); bench.rotation.y = Math.PI; lobby.add(bench);
  wallRect(benchX, benchZ, 2.4, 0.9, 0);
  const dirCanvas = document.createElement('canvas'); dirCanvas.width = 640; dirCanvas.height = 360;
  const dirTex = new THREE.CanvasTexture(dirCanvas); dirTex.colorSpace = THREE.SRGBColorSpace;
  const dirBoard = new THREE.Mesh(new THREE.PlaneGeometry(4.4, 2.5), new THREE.MeshBasicMaterial({ map: dirTex }));
  dirBoard.position.set(-4.2, 1.9, -D / 2 + 0.2); lobby.add(dirBoard);
  lobby.add(block(4.6, 2.7, 0.12, mat(C.dark), -4.2, 0.55, -D / 2 + 0.12));
  wallRect(-4.2, -D / 2 + 0.15, 4.6, 0.3, 0);
  function drawDirectory(list) {
    const ctx = dirCanvas.getContext('2d');
    ctx.fillStyle = '#0f172a'; ctx.fillRect(0, 0, 640, 360);
    ctx.fillStyle = '#93c5fd'; ctx.font = '700 34px Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle';
    ctx.fillText('Ваши этажи', 28, 36);
    ctx.fillStyle = '#64748b'; ctx.font = '500 18px Inter, system-ui, sans-serif';
    ctx.fillText('1  Лобби и ресепшен', 400, 36);
    const two = list.length > 6;
    const rows = list.slice(0, 12);
    rows.forEach((f, i) => {
      const col = i < 6 ? 0 : 1, row = i % 6;
      const rh = two ? 44 : Math.min(64, 264 / Math.max(1, rows.length)); // мало этажей — строки крупнее
      const y = 92 + row * rh, x0 = 28 + col * 306, w = two ? 290 : 584;
      if (f.cur) { ctx.fillStyle = '#1d4ed8'; ctx.fillRect(x0 - 10, y - rh / 2 + 2, w, rh - 4); }
      ctx.fillStyle = f.cur ? '#ffffff' : '#e2e8f0'; ctx.font = `${f.cur ? 700 : 600} ${two ? 24 : 30}px Inter, system-ui, sans-serif`;
      const max = two ? 17 : 36;
      const nm = String(f.name || 'Офис');
      ctx.fillText(`${i + 2}  ${nm.length > max ? `${nm.slice(0, max - 1)}…` : nm}`, x0, y);
    });
    if (list.length > rows.length) { ctx.fillStyle = '#94a3b8'; ctx.font = '500 20px Inter, system-ui, sans-serif'; ctx.fillText(`и ещё этажей: ${list.length - rows.length}`, 28, 344); }
    dirTex.needsUpdate = true;
  }

  // стены лобби: стекло с проёмом входа
  tallRect(0, -D / 2, W, 0.4, 0); tallRect(-W / 2, 0, 0.4, D, 0); tallRect(W / 2, 0, 0.4, D, 0);
  tallRect(-(DOOR_W / 2 + sw / 2), D / 2, sw, 0.4, 0); tallRect(DOOR_W / 2 + sw / 2, D / 2, sw, 0.4, 0);

  // ---------- этажи, фасад, лифт: перестраиваются под число вкладок ----------
  let upper = null, upperRects = [], lights = [], levels = 0, logoSprite = null;
  function clearUpper() {
    if (!upper) return;
    g.remove(upper);
    upper.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map && o.material.map !== upperTex && o.material.map !== lobbyTex) o.material.map.dispose(); });
    for (const r of upperRects) { const i = walls.indexOf(r); if (i >= 0) walls.splice(i, 1); }
    for (const l of lights) { const i = windows.indexOf(l); if (i >= 0) windows.splice(i, 1); }
    upperRects = []; lights = [];
  }

  function setFloors(list) {
    clearUpper();
    upper = new THREE.Group();
    levels = list.length;
    const n = list.length;
    const roofY = Office.levelY(n) + FH - SLAB; // верх последнего этажа
    const H = roofY - H1;
    // стеклянный фасад этажей
    for (const [w, px, pz, rot] of [[W, 0, -D / 2, 0], [W, 0, D / 2, 0], [D, -W / 2, 0, Math.PI / 2], [D, W / 2, 0, Math.PI / 2]]) {
      const m = glassPlane(w, H, upperGlass, w / 2, H / FH);
      m.position.set(px, H1 + H / 2, pz); m.rotation.y = rot; upper.add(m);
    }
    // колонны по углам и по сторонам
    // над входом колонна начинается от перекрытия лобби, а не стоит посреди дверей
    for (const cx of [-W / 2, -W / 4, 0, W / 4, W / 2]) for (const cz of [-D / 2, D / 2]) {
      const overDoor = cz === D / 2 && Math.abs(cx) < DOOR_W / 2 + 0.5;
      upper.add(overDoor ? block(0.35, roofY - H1, 0.35, M.column, cx, H1, cz) : block(0.35, roofY, 0.35, M.column, cx, 0, cz));
    }
    for (const cz of [-D / 4, 0, D / 4]) for (const cx of [-W / 2, W / 2]) upper.add(block(0.35, roofY, 0.35, M.column, cx, 0, cz));
    // перекрытия: потолок лобби и полы этажей
    const slabMat = M.slab;
    for (let l = 1; l <= n; l++) {
      const y = Office.levelY(l);
      upper.add(box(W + 0.3, SLAB, D + 0.3, slabMat, 0, y - SLAB / 2, 0));
      // наружный торец перекрытия
      upper.add(box(W + 0.4, 0.16, 0.05, M.frame, 0, y - SLAB / 2, D / 2 + 0.17, { cast: false }));
      // стены этажа для столкновений
      tallRect(0, -D / 2, W, 0.4, l, upperRects); tallRect(0, D / 2, W, 0.4, l, upperRects);
      tallRect(-W / 2, 0, 0.4, D, l, upperRects); tallRect(W / 2, 0, 0.4, D, l, upperRects);
    }
    // крыша, парапет, техника, корона
    upper.add(box(W + 0.3, SLAB, D + 0.3, M.roof, 0, roofY + SLAB / 2, 0));
    for (const [w, d, px, pz] of [[W + 0.6, 0.3, 0, -D / 2], [W + 0.6, 0.3, 0, D / 2], [0.3, D, -W / 2, 0], [0.3, D, W / 2, 0]]) {
      upper.add(block(w, 1.1, d, M.accent, px, roofY, pz));
    }
    upper.add(block(5, 1.6, 4, M.core, 6, roofY + SLAB, -6));
    upper.add(block(3, 1.2, 3, M.roof, -4, roofY + SLAB, 6));
    for (let i = 0; i < 3; i++) upper.add(block(1.2, 0.8, 1.2, mat(0xa1a1aa), 10 + i * 1.6, roofY + SLAB, 8));
    logoSprite = labelSprite('Blocko Office', { size: 44, color: '#ffffff', bg: 'rgba(37,99,235,0.97)', scale: 1.4 });
    logoSprite.position.set(0, roofY + 5, 0); upper.add(logoSprite);

    // шахта лифта на всю высоту, двери на каждом этаже
    const coreH = roofY + 1.8;
    upper.add(block(core.x2 - core.x1, coreH, core.z2 - core.z1, M.core, core.cx, 0, core.cz));
    for (let l = 0; l <= n; l++) {
      const y = Office.levelY(l) + (l === 0 ? 0.04 : 0);
      upper.add(block(0.06, 2.5, 1.9, M.lift, core.x2 + 0.03, y, core.cz));
      upper.add(block(0.04, 2.5, 0.03, M.frame, core.x2 + 0.07, y, core.cz));
      upper.add(block(0.08, 2.7, 0.12, M.frame, core.x2 + 0.04, y, core.cz - 1.0));
      upper.add(block(0.08, 2.7, 0.12, M.frame, core.x2 + 0.04, y, core.cz + 1.0));
      const num = textPlane(String(l + 1), 0.5, 0.35, { bg: '#0f172a', color: '#93c5fd' });
      num.material.clippingPlanes = [plane];
      num.position.set(core.x2 + 0.07, y + 2.85, core.cz); num.rotation.y = Math.PI / 2; upper.add(num);
      tallRect(core.cx, core.cz, core.x2 - core.x1, core.z2 - core.z1, l, upperRects);
    }

    // таблички этажей на южном фасаде и свет под потолком у занятых этажей
    list.forEach((f, i) => {
      const l = i + 1;
      const y = Office.levelY(l);
      const plate = f.taken
        ? textPlane(`${Office.floorLabel(i)} · ${f.name}`, 8.5, 0.9, { bg: '#ffffff', color: '#1e3a8a', align: 'left' })
        : textPlane('Сдаётся в аренду', 6.5, 0.9, { bg: '#fef3c7', color: '#92400e' });
      plate.material.clippingPlanes = [plane];
      plate.position.set(f.taken ? -W / 2 + 5.2 : -W / 2 + 4.3, y + 3.2, D / 2 + 0.12);
      upper.add(plate);
      if (f.taken) {
        const lm = clipMat(plane, 0xfefce8, { emissive: 0xfff3c4, emissiveIntensity: 0 });
        for (let lz = -D / 2 + 6; lz < D / 2 - 3; lz += 8) upper.add(box(W - 6, 0.06, 0.35, lm, 1.5, y + FH - SLAB - 0.08, lz, { cast: false }));
        lights.push({ material: lm });
        windows.push(lights[lights.length - 1]);
      }
    });
    g.add(upper);
    drawDirectory(list);
  }

  // ---------- срез ----------
  let cutY = Infinity;
  function setCut(y) {
    if (y === cutY) return;
    cutY = y;
    plane.constant = Number.isFinite(y) ? y : 1e6;
    if (logoSprite) logoSprite.visible = !Number.isFinite(y);
  }

  const inside = (p) => Math.abs(p.x - x) < W / 2 && Math.abs(p.z - z) < D / 2;
  /** Убрать здание целиком: сцена, стены, свет. Перед постройкой здания другого размера */
  function dispose() {
    clearUpper();
    scene.remove(g);
    g.traverse((o) => { if (o.geometry) o.geometry.dispose(); });
    upperTex.dispose(); lobbyTex.dispose(); dirTex.dispose();
    for (const r of own) { const i = walls.indexOf(r); if (i >= 0) walls.splice(i, 1); }
    own.length = 0;
  }
  return {
    x, z, W, D, plane, group: g,
    door: { x, z: z + D / 2 + 2.5 },
    reception: { x: x + recX, z: z + recZ + 1.8 },
    elevator: { x: x + core.exit.x, z: z + core.exit.z },
    // где встать, чтобы читать табло этажей
    directory: { x: x - 4.2, z: z - D / 2 + 2.2 },
    inside,
    // из любой точки лобби к выходу: на ось входа и наружу
    exit: (p) => [{ x: p.x, z: p.z }, { x: x + (p.x - x > 0 ? 2 : -2), z: Math.max(p.z, z - 4) }, { x, z: z + D / 2 - 2 }, { x, z: z + D / 2 + 2.5 }],
    setFloors, setCut, dispose, levels: () => levels,
    cutFor: (level) => (level === 0 ? H1 - 1.2 : Office.levelY(level) + 3.6),
  };
}
