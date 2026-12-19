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
 * W, D — размер здания снаружи. Этаж офиса внутри может быть больше (Office.officeSize): пока вы на этаже, башня спрятана.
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
    lift: cm(0xcbd5e1, { metalness: 0.75, roughness: 0.25 }), roof: cm(0x71717a), column: cm(0xf8fafc), unit: cm(0xa1a1aa),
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
      // стены этажей для столкновений ставит сам офис (city-rooms.js): этаж внутри может быть больше здания
    }
    // крыша, парапет, техника, корона
    upper.add(box(W + 0.3, SLAB, D + 0.3, M.roof, 0, roofY + SLAB / 2, 0));
    for (const [w, d, px, pz] of [[W + 0.6, 0.3, 0, -D / 2], [W + 0.6, 0.3, 0, D / 2], [0.3, D, -W / 2, 0], [0.3, D, W / 2, 0]]) {
      upper.add(block(w, 1.1, d, M.accent, px, roofY, pz));
    }
    upper.add(block(5, 1.6, 4, M.core, 6, roofY + SLAB, -6));
    upper.add(block(3, 1.2, 3, M.roof, -4, roofY + SLAB, 6));
    for (let i = 0; i < 3; i++) upper.add(block(1.2, 0.8, 1.2, M.unit, 10 + i * 1.6, roofY + SLAB, 8)); // режется вместе с крышей, иначе висит в небе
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
      if (l === 0) tallRect(core.cx, core.cz, core.x2 - core.x1, core.z2 - core.z1, l, upperRects);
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

  // ---------- часы на фасаде: светящиеся цифры на стекле над входом, видно только с улицы ----------
  // Плоскость смотрит наружу (одна сторона): изнутри здания её не видно. Режется срезом вместе с этажом.
  // Табло — между колоннами фасада (±W/4), перед ними: часы слева от средней колонны, минуты справа, двоеточие — на ней.
  const clockW = Math.max(12, W / 2 - 1.2), clockH = Math.min(4.2, FH - SLAB - 0.9);
  const FZ = D / 2 + 0.24; // перед колоннами фасада
  const clockCv = document.createElement('canvas'); clockCv.width = 2048; clockCv.height = Math.round(2048 * clockH / clockW);
  const clockTex = new THREE.CanvasTexture(clockCv); clockTex.colorSpace = THREE.SRGBColorSpace; clockTex.anisotropy = 8;
  const clockMat = new THREE.MeshBasicMaterial({ map: clockTex, transparent: true, depthWrite: false, toneMapped: false, clippingPlanes: [plane] });
  const clockM = new THREE.Mesh(new THREE.PlaneGeometry(clockW, clockH), clockMat);
  clockM.position.set(0, Office.levelY(1) + (FH - SLAB) / 2, FZ); clockM.renderOrder = 3; g.add(clockM);
  // мягкий ореол: свет от табло и цифр года рассеивается по стеклу вокруг
  const haloCv = document.createElement('canvas'); haloCv.width = haloCv.height = 256;
  { const gx = haloCv.getContext('2d'), rg = gx.createRadialGradient(128, 128, 0, 128, 128, 128); rg.addColorStop(0, 'rgba(255,255,255,0.9)'); rg.addColorStop(0.45, 'rgba(255,255,255,0.32)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); gx.fillStyle = rg; gx.fillRect(0, 0, 256, 256); }
  const haloTex = new THREE.CanvasTexture(haloCv);
  const haloMat = (color) => new THREE.MeshBasicMaterial({ map: haloTex, color, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false, clippingPlanes: [plane] });
  const clockHalo = new THREE.Mesh(new THREE.PlaneGeometry(clockW * 1.35, clockH * 2.2), haloMat(0x7dd3fc));
  clockHalo.position.set(0, clockM.position.y, FZ - 0.02); clockHalo.renderOrder = 2; g.add(clockHalo);
  // вечером — мягкое свечение на тротуаре перед входом
  const glowCv = document.createElement('canvas'); glowCv.width = 256; glowCv.height = 128;
  { const gx = glowCv.getContext('2d'), rg = gx.createRadialGradient(128, 0, 4, 128, 0, 128); rg.addColorStop(0, 'rgba(255,255,255,1)'); rg.addColorStop(1, 'rgba(255,255,255,0)'); gx.fillStyle = rg; gx.fillRect(0, 0, 256, 128); }
  const glowTex = new THREE.CanvasTexture(glowCv);
  const glowM = new THREE.Mesh(new THREE.PlaneGeometry(clockW, 9), new THREE.MeshBasicMaterial({ map: glowTex, color: 0xdbeafe, transparent: true, opacity: 0, depthWrite: false, blending: THREE.AdditiveBlending, toneMapped: false }));
  glowM.rotation.x = -Math.PI / 2; glowM.position.set(0, 0.035, D / 2 + 4.5); glowM.visible = false; g.add(glowM);
  // цифры наступающего года над часами (только в новогодний сезон): неон с ореолом, тоже только с улицы
  const yearW = Math.max(14, Math.min(W * 0.56, 26)), yearH = yearW * 0.3;
  const yearCv = document.createElement('canvas'); yearCv.width = 2048; yearCv.height = Math.round(2048 * yearH / yearW);
  const yearTex = new THREE.CanvasTexture(yearCv); yearTex.colorSpace = THREE.SRGBColorSpace; yearTex.anisotropy = 8;
  const yearMat = new THREE.MeshBasicMaterial({ map: yearTex, transparent: true, depthWrite: false, toneMapped: false, clippingPlanes: [plane] });
  const yearM = new THREE.Mesh(new THREE.PlaneGeometry(yearW, yearH), yearMat);
  yearM.renderOrder = 3; yearM.visible = false; g.add(yearM);
  const yearHalo = new THREE.Mesh(new THREE.PlaneGeometry(yearW * 1.5, yearH * 2.4), haloMat(0xffb547));
  yearHalo.renderOrder = 2; yearHalo.visible = false; g.add(yearHalo);
  let yearKey = '';
  function drawYear(text, nb) {
    const ctx = yearCv.getContext('2d'), cw = yearCv.width, ch = yearCv.height;
    ctx.clearRect(0, 0, cw, ch);
    const size = Math.round(ch * 0.74), y = ch * 0.53;
    ctx.font = `900 ${size}px Inter, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineJoin = 'round';
    // неон: широкий тёплый ореол, золотая трубка, белая сердцевина
    const glow = 0.5 + 0.5 * nb;
    ctx.shadowColor = `rgba(255,120,40,${0.75 * glow})`; ctx.shadowBlur = ch * 0.16;
    ctx.strokeStyle = 'rgba(255,140,50,0.55)'; ctx.lineWidth = ch * 0.07; ctx.strokeText(text, cw / 2, y);
    ctx.shadowColor = `rgba(255,200,80,${0.95 * glow})`; ctx.shadowBlur = ch * 0.07;
    const gr = ctx.createLinearGradient(0, ch * 0.15, 0, ch * 0.9);
    gr.addColorStop(0, '#fff3c4'); gr.addColorStop(0.5, '#fbbf24'); gr.addColorStop(1, '#f97316');
    ctx.fillStyle = gr; ctx.fillText(text, cw / 2, y);
    ctx.shadowBlur = ch * 0.03; ctx.shadowColor = 'rgba(255,255,255,0.9)';
    ctx.strokeStyle = 'rgba(255,252,235,0.95)'; ctx.lineWidth = ch * 0.012; ctx.strokeText(text, cw / 2, y);
    ctx.shadowBlur = 0;
    yearTex.needsUpdate = true;
  }
  /** Год над часами: на этаже над часами, а если этаж один — на крыше над фасадом */
  function placeYear() {
    const y = levels >= 2 ? Office.levelY(2) + (FH - SLAB) / 2 + 0.3 : Office.levelY(levels || 1) + FH - SLAB + 1.1 + yearH / 2 + 0.2;
    yearM.position.set(0, y, FZ + 0.02); yearHalo.position.set(0, y, FZ - 0.01);
  }
  /** Где на фасаде табло и год (координаты здания): новогодние звёзды их обходят */
  function facadeKeep() {
    placeYear();
    const r = (m, w, h) => ({ x1: -w / 2, x2: w / 2, y1: m.position.y - h / 2, y2: m.position.y + h / 2 });
    return [r(clockM, clockW + 1, clockH + 1), r(yearM, yearW + 1, yearH + 1)];
  }
  let clockKey = '';
  function drawClock(f, nb) {
    const ctx = clockCv.getContext('2d'), cw = clockCv.width, ch = clockCv.height;
    ctx.clearRect(0, 0, cw, ch);
    // табло из тонированного стекла: скруглённое, с тонкой светящейся кромкой
    const pad = ch * 0.04, rr = ch * 0.16;
    ctx.fillStyle = `rgba(4,10,22,${0.5 + 0.2 * nb})`;
    ctx.beginPath(); ctx.roundRect(pad, pad, cw - pad * 2, ch - pad * 2, rr); ctx.fill();
    ctx.strokeStyle = `rgba(125,211,252,${0.35 + 0.35 * nb})`; ctx.lineWidth = ch * 0.012;
    ctx.shadowColor = 'rgba(56,189,248,0.8)'; ctx.shadowBlur = ch * 0.05 * nb;
    ctx.beginPath(); ctx.roundRect(pad + ch * 0.03, pad + ch * 0.03, cw - (pad + ch * 0.03) * 2, ch - (pad + ch * 0.03) * 2, rr * 0.8); ctx.stroke();
    ctx.shadowBlur = 0;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const light = (draw) => {
      // два прохода: голубой ореол и чистые белые цифры
      ctx.shadowColor = `rgba(125,211,252,${0.55 + 0.4 * nb})`; ctx.shadowBlur = ch * (0.05 + 0.09 * nb);
      ctx.fillStyle = 'rgba(224,242,254,0.9)'; draw();
      ctx.shadowBlur = 0; ctx.fillStyle = '#ffffff'; draw();
    };
    if (f.kind === 'name') {
      let size = Math.round(ch * 0.42);
      ctx.font = `500 ${size}px Inter, system-ui, sans-serif`;
      const w = ctx.measureText(f.text).width;
      if (w > cw * 0.84) { size = Math.floor(size * cw * 0.84 / w); ctx.font = `500 ${size}px Inter, system-ui, sans-serif`; }
      light(() => ctx.fillText(f.text, cw / 2, ch * 0.52));
    } else {
      // часы — в левой половине, минуты — в правой, цифры в одинаковых клетках (не прыгают)
      const [hh, mm] = f.text.split(':');
      const size = Math.round(ch * 0.7), cell = size * 0.62;
      ctx.font = `200 ${size}px Inter, system-ui, sans-serif`;
      const group = (str, cx) => { const n = str.length; [...str].forEach((c, k) => ctx.fillText(c, cx + (k - (n - 1) / 2) * cell, ch * 0.535)); };
      light(() => { group(hh, cw * 0.27); group(mm, cw * 0.73); });
      // двоеточие — две круглые точки на средней колонне, мигают раз в секунду
      ctx.globalAlpha = f.colon ? 1 : 0.15;
      light(() => { for (const yy of [0.38, 0.66]) { ctx.beginPath(); ctx.arc(cw / 2, ch * yy, ch * 0.042, 0, Math.PI * 2); ctx.fill(); } });
      ctx.globalAlpha = 1;
    }
    clockTex.needsUpdate = true;
  }
  /** Часы: f — из BlockoBossWall.clockFace, night — 0 днём … 1 ночью; year — цифры года в новогодний сезон, иначе пусто */
  function setClock(f, night, year) {
    if (!f) return;
    const on = levels > 0;
    clockM.visible = on;
    const nb = Math.max(0, Math.min(1, (night - 0.35) / 0.4)); // вечер: как лампы в окнах
    yearM.visible = on && !!year;
    yearHalo.visible = yearM.visible;
    clockHalo.visible = on;
    clockHalo.material.opacity = 0.06 + 0.26 * nb;
    if (yearM.visible) {
      placeYear();
      yearMat.opacity = 0.9 + 0.1 * nb;
      yearHalo.material.opacity = (0.22 + 0.55 * nb) * (0.9 + 0.1 * Math.sin(Date.now() / 900));
      const yk = `${year}|${Math.round(nb * 8)}`;
      if (yk !== yearKey) { yearKey = yk; drawYear(String(year), Math.round(nb * 8) / 8); }
    }
    glowM.visible = on && nb > 0.02;
    glowM.material.opacity = 0.32 * nb;
    if (!on) return;
    clockMat.opacity = f.a * (0.82 + 0.18 * nb);
    const key = `${f.kind}|${f.text}|${f.colon ? 1 : 0}|${Math.round(nb * 8)}`;
    if (key !== clockKey) { clockKey = key; drawClock(f, Math.round(nb * 8) / 8); }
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
    upperTex.dispose(); lobbyTex.dispose(); dirTex.dispose(); clockTex.dispose(); glowTex.dispose(); clockMat.dispose(); glowM.material.dispose(); yearTex.dispose(); yearMat.dispose(); haloTex.dispose(); clockHalo.material.dispose(); yearHalo.material.dispose();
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
    setFloors, setCut, setClock, facadeKeep, dispose, levels: () => levels,
    cutFor: (level) => (level === 0 ? H1 - 1.2 : Office.levelY(level) + 3.6),
  };
}
