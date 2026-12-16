// Офис проекта на этаже стеклянного бизнес-центра (второй этаж, над ресепшеном).
// Детали строятся сразу, но показываются, только когда герой на этом этаже: так дешевле.
// Только картинка и геометрия; кто где сидит, решает office-app.js.
import { THREE, mat, texMat, box, softBlock, block, textPlane, disposeGroup, colorOf } from './city-kit.js';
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

// Стекло перегородок: светлое, полупрозрачное, общее на весь этаж
const glassMat = () => new THREE.MeshStandardMaterial({ color: 0xdbeafe, transparent: true, opacity: 0.2, roughness: 0.05, metalness: 0.1, depthWrite: false, side: THREE.DoubleSide });

/** Офисное кресло на колёсиках: спинка сзади (−z), сидящий смотрит на +z */
function officeChair(color) {
  const c = new THREE.Group();
  const dark = mat(0x3f3f46), metal = mat(0x71717a, { metalness: 0.5, roughness: 0.4 }), fabric = mat(color);
  c.add(mesh(G.star, dark, 0, 0.04, 0)); c.add(mesh(G.pole, metal, 0, 0.25, 0));
  c.add(mesh(G.seat, fabric, 0, 0.48, 0)); c.add(mesh(G.back, fabric, 0, 0.85, -0.25));
  return c;
}

const initials = (name) => String(name || '?').trim().split(/\s+/).slice(0, 2).map((w) => w[0] || '').join('').toUpperCase() || '?';
const photos = new Map(); // адрес фото → картинка (загружается один раз на страницу)
function photoOf(url, onLoad) {
  if (!/^(https:\/\/|data:image\/)/.test(url || '')) return null;
  let p = photos.get(url);
  if (!p) {
    p = { img: new Image(), ok: false, wait: [] };
    p.img.crossOrigin = 'anonymous';
    p.img.onload = () => { p.ok = true; for (const f of p.wait.splice(0)) f(); };
    p.img.onerror = () => { p.wait = []; };
    p.img.src = url;
    photos.set(url, p);
  }
  if (!p.ok && onLoad) p.wait.push(onLoad);
  return p;
}

/**
 * Комната этажа. idx — номер вкладки (0 — второй этаж), tower — {x, z} центра башни,
 * walls — общий список стен города (у стен этажа свой уровень lv).
 * План этажа (зоны, столы, кресла) считает city-office.js: officePlan.
 * Возвращает { idx, level, y, x, z, W, D, desks, chairs, elevator, drawBoard(columns, cards), drawTeam(list), setVisible(on), dispose() }.
 */
export function buildRoom(scene, walls, idx, { name, seats, theme = 'light', tower }) {
  const T = Office.THEMES[theme] || Office.THEMES.light;
  const plan = Office.officePlan(seats);
  const { W, D } = plan;
  const core = Office.liftCore(W, D);
  const level = idx + 1;
  const y = Office.levelY(level);
  const x = tower.x, z = tower.z;
  const g = new THREE.Group();
  g.position.set(x, y, z);
  g.visible = false;
  const mine = [];
  const textures = [];
  const wall = (cx, cz, w, d, tall) => { const r = { x1: x + cx - w / 2, z1: z + cz - d / 2, x2: x + cx + w / 2, z2: z + cz + d / 2, lv: level, room: idx }; if (tall) r.tall = true; walls.push(r); mine.push(r); };
  const put = (list) => { for (const r of F.arrange(g, list, { ox: x, oz: z })) { r.lv = level; r.room = idx; walls.push(r); mine.push(r); } };
  const rectOf = (r) => ({ w: r.x2 - r.x1, d: r.z2 - r.z1, cx: (r.x1 + r.x2) / 2, cz: (r.z1 + r.z2) / 2 });
  const floorPatch = (r, m, h = 0.026) => { const q = rectOf(r); g.add(box(q.w, 0.012, q.d, m, q.cx, h, q.cz, { cast: false })); };

  // ---------- пол: светлое основание, ковролин в рабочей зоне, паркет в чилл-зоне и кабинете ----------
  g.add(box(W - 0.6, 0.02, D - 0.6, mat(0xe7e5e4, { roughness: 0.6 }), 0, 0.01, 0, { cast: false }));
  floorPatch({ x1: plan.work.x1, z1: plan.work.z1, x2: plan.work.x2, z2: plan.work.z2 - 0.6 }, texMat('carpet', 14, T.carpet, { roughness: 1 }));
  floorPatch(plan.chill, texMat('wood', 6, 0xe7c9a0, { roughness: 0.55 }));
  // свои кабинеты: паркет, у руководителя темнее
  const cabWood = texMat('wood', 3, 0xd9b48a, { roughness: 0.5 }), bossWood = texMat('wood', 3, 0xc8a27a, { roughness: 0.5 });
  for (const c of plan.cabins) floorPatch(c.rect, c.boss ? bossWood : cabWood);
  floorPatch(plan.meeting, texMat('carpet', 6, 0xdbe4f0, { roughness: 1 }));
  floorPatch(plan.hall, texMat('carpet', 8, 0x334155, { roughness: 1 }));

  // ---------- дальняя стена: название этажа, большой экран доски, акустические панели ----------
  const bw = plan.backWall, wz = bw.z;
  const wallW = bw.x2 - bw.x1, wallCx = (bw.x1 + bw.x2) / 2;
  g.add(block(wallW, 4.5, 0.25, mat(T.wall), wallCx, 0, wz)); // стены в полтора раза выше
  g.add(block(wallW, 0.12, 0.27, mat(T.accent), wallCx, 0, wz));
  wall(wallCx, wz, wallW, 0.4, true);
  const plate = textPlane(`${Office.floorLabel(idx)} · ${name}`, 7.2, 0.8, { bg: hex(T.accent), color: '#ffffff' });
  plate.position.set(bw.x1 + 4.6, 3.6, wz + 0.14); g.add(plate);
  const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 512;
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  textures.push(tex);
  const scrW = 6.25, scrH = 2.5, scrX = plan.screenX;
  g.add(box(scrW + 0.24, scrH + 0.24, 0.1, mat(0x18181b), scrX, 2.0, wz + 0.17));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(scrW, scrH), new THREE.MeshBasicMaterial({ map: tex }));
  screen.position.set(scrX, 2.0, wz + 0.225); g.add(screen);
  // войлочные панели гасят эхо: под табличкой и справа от экрана
  const felt = [mat(0x94a3b8, { roughness: 1 }), mat(0xbfdbfe, { roughness: 1 }), mat(0x64748b, { roughness: 1 })];
  const panelXs = [];
  for (let px = bw.x1 + 1.2; px < scrX - scrW / 2 - 1; px += 1.4) panelXs.push(px);
  for (let px = scrX + scrW / 2 + 1.6; px < bw.x2 - 0.8; px += 1.4) panelXs.push(px);
  panelXs.forEach((px, k) => g.add(box(1.2, 1.2, 0.06, felt[k % 3], px, 1.8, wz + 0.16, { cast: false })));
  put([[F.plant(1.6), scrX - scrW / 2 - 0.7, wz + 0.6], [F.plant(1.6), scrX + scrW / 2 + 0.7, wz + 0.6]]);

  // ---------- стеклянные перегородки, двери с табличками ----------
  const gm = glassMat();
  const frame = mat(0x334155, { metalness: 0.4, roughness: 0.4 });
  const GH = 3.0;
  // сплошные стены, к которым стоят кабинеты: с обеих сторон на них висят календарь, задачи, часы, картина
  const spineMat = mat(T.wall);
  for (const sp of plan.spines) {
    const len = sp.z2 - sp.z1, cz = (sp.z1 + sp.z2) / 2;
    g.add(block(0.24, GH + 0.2, len, spineMat, sp.x, 0, cz));
    g.add(block(0.26, 0.1, len, mat(T.accent), sp.x, GH + 0.1, cz));
    wall(sp.x, cz, 0.3, len, true);
  }
  for (const s of plan.glass) {
    const len = Math.hypot(s.x2 - s.x1, s.z2 - s.z1);
    if (len < 0.05) continue;
    const along = Math.abs(s.x2 - s.x1) > Math.abs(s.z2 - s.z1); // вдоль x
    const cx = (s.x1 + s.x2) / 2, cz = (s.z1 + s.z2) / 2;
    const sz = (w, h, d) => (along ? [w, h, d] : [d, h, w]);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(...sz(len, GH, 0.04)), gm);
    pane.position.set(cx, GH / 2, cz); pane.renderOrder = 2; g.add(pane);
    g.add(box(...sz(len, 0.06, 0.08), frame, cx, GH, cz, { cast: false }));
    g.add(box(...sz(len, 0.08, 0.08), frame, cx, 0.04, cz, { cast: false }));
    const posts = Math.max(1, Math.round(len / 2.4));
    for (let k = 0; k <= posts; k++) {
      const t = k / posts;
      g.add(box(0.06, GH, 0.06, frame, s.x1 + (s.x2 - s.x1) * t, GH / 2, s.z1 + (s.z2 - s.z1) * t, { cast: false }));
    }
    const ww = along ? len : 0.2, dd = along ? 0.2 : len;
    wall(cx, cz, ww, dd, true);
  }
  const doorSign = (d, text, side) => {
    g.add(box(0.1, 0.1, d.z2 - d.z1 + 0.1, frame, d.x, GH, (d.z1 + d.z2) / 2, { cast: false }));
    const pl = textPlane(text, 2.6, 0.42, { bg: '#ffffff', color: '#1e3a8a', px: 56 });
    pl.rotation.y = side * Math.PI / 2;
    pl.position.set(d.x + side * 0.08, GH - 0.3, (d.z1 + d.z2) / 2); g.add(pl);
  };
  doorSign(plan.doors.meeting, 'Переговорная', 1);
  doorSign(plan.doors.hall, 'Зал презентаций', 1);

  // раздвижные стеклянные двери кабинетов: подходишь — створка уезжает в сторону; табличка с именем над дверью
  const cabDoors = plan.cabins.map((c) => {
    const d = c.door, len = d.z2 - d.z1, cz = (d.z1 + d.z2) / 2;
    g.add(box(0.1, 0.1, len + 0.1, frame, d.x, GH, cz, { cast: false }));
    const leaf = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.BoxGeometry(0.03, GH - 0.12, len), gm); pane.position.y = (GH - 0.12) / 2; pane.renderOrder = 2;
    leaf.add(pane);
    leaf.add(box(0.05, GH - 0.12, 0.05, frame, 0, (GH - 0.12) / 2, -len / 2 + 0.03, { cast: false }));
    leaf.add(box(0.05, GH - 0.12, 0.05, frame, 0, (GH - 0.12) / 2, len / 2 - 0.03, { cast: false }));
    leaf.add(box(0.04, 0.5, 0.04, mat(0xd4d4d8, { metalness: 0.7, roughness: 0.3 }), c.dir * 0.05, 1.05, len / 2 - 0.25, { cast: false }));
    const off = c.dir * 0.07; // створка едет снаружи перед стеклом
    leaf.position.set(d.x + off, 0, cz); g.add(leaf);
    // закрытая дверь — стена; открытая — проход
    const r = { x1: x + d.x - 0.1, z1: z + d.z1, x2: x + d.x + 0.1, z2: z + d.z2, lv: level, room: idx, door: true, off: false };
    walls.push(r); mine.push(r);
    // табличка: снаружи над дверью
    const pc = document.createElement('canvas'); pc.width = 512; pc.height = 96;
    const pt = new THREE.CanvasTexture(pc); pt.colorSpace = THREE.SRGBColorSpace; textures.push(pt);
    const plateM = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.36), new THREE.MeshBasicMaterial({ map: pt }));
    plateM.rotation.y = c.dir * Math.PI / 2;
    plateM.position.set(d.x + c.dir * 0.08, GH - 0.3, cz); g.add(plateM);
    return { i: c.i, c, leaf, r, cz, len, open: 0, base: cz, canvas: pc, tex: pt, plate: { name: '', st: '' } };
  });
  /** Табличка на двери: имя хозяина и статус лампочкой (зелёный — свободен, красный — не беспокоить, серый — нет на месте) */
  function drawPlate(dd, name, st) {
    if (dd.plate.name === name && dd.plate.st === st) return;
    dd.plate = { name, st };
    const ctx = dd.canvas.getContext('2d');
    ctx.fillStyle = '#ffffff'; ctx.fillRect(0, 0, 512, 96);
    ctx.fillStyle = dd.c.boss ? '#1e3a8a' : '#334155'; ctx.fillRect(0, 0, 10, 96);
    const lamp = { free: '#22c55e', busy: '#f59e0b', dnd: '#ef4444', away: '#a1a1aa' }[st] || '#a1a1aa';
    ctx.fillStyle = lamp; ctx.beginPath(); ctx.arc(462, 48, 22, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#0f172a'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.font = '700 38px Inter, system-ui, sans-serif';
    ctx.fillText(cut(ctx, name || (dd.c.boss ? 'Руководитель' : 'Свободный кабинет'), 400), 32, dd.c.boss && name ? 36 : 48);
    if (dd.c.boss && name) { ctx.fillStyle = '#64748b'; ctx.font = '500 24px Inter, system-ui, sans-serif'; ctx.fillText('руководитель', 32, 74); }
    dd.tex.needsUpdate = true;
  }
  cabDoors.forEach((dd) => drawPlate(dd, '', 'away'));
  /**
   * Двери за кадр: открываются, когда рядом кто-то, кому можно войти (people — [{ x, z, uid }] в координатах сцены).
   * locked(i, uid) — дверь закрыта для этого человека (хозяин просил не беспокоить).
   */
  function updateDoors(dt, people, locked) {
    for (const dd of cabDoors) {
      const d = dd.c.door, dx = x + d.x, dz = z + dd.cz;
      const want = people.some((p) => Math.hypot(p.x - dx, p.z - dz) < 2.2 && !(locked && locked(dd.i, p.uid))) ? 1 : 0;
      if (dd.open !== want) dd.open = want > dd.open ? Math.min(1, dd.open + dt * 2.6) : Math.max(0, dd.open - dt * 1.8);
      // створка уезжает к перегородке (к концу кабинета)
      dd.leaf.position.z = dd.base + dd.open * (dd.len - 0.1);
      dd.r.off = dd.open > 0.7;
    }
  }

  // ---------- стена команды у лифта: фото и имена всех, кто в проекте ----------
  const tw = plan.teamWall, twW = tw.x2 - tw.x1, twCx = (tw.x1 + tw.x2) / 2;
  g.add(block(twW, 3.2, 0.25, mat(0xf8fafc), twCx, 0, tw.z));
  g.add(block(twW, 0.1, 0.27, mat(T.accent), twCx, 3.1, tw.z));
  wall(twCx, tw.z, twW, 0.4, true);
  const teamCanvas = document.createElement('canvas'); teamCanvas.width = 2048; teamCanvas.height = 640;
  const teamTex = new THREE.CanvasTexture(teamCanvas); teamTex.colorSpace = THREE.SRGBColorSpace; teamTex.anisotropy = 4;
  textures.push(teamTex);
  const teamBoard = new THREE.Mesh(new THREE.PlaneGeometry(twW - 0.6, (twW - 0.6) * 640 / 2048), new THREE.MeshBasicMaterial({ map: teamTex }));
  teamBoard.rotation.y = Math.PI; // лицом к лифту (−z)
  teamBoard.position.set(twCx, 1.75, tw.z - 0.14); g.add(teamBoard);
  put([[F.plant(1.8), tw.x2 + 0.6, tw.z - 0.6], [F.plant(1.4), core.x2 + 0.6, core.z1 + 0.4]]);

  let team = [];
  function drawTeam(list) {
    team = Array.isArray(list) ? list : [];
    const ctx = teamCanvas.getContext('2d');
    const Wc = teamCanvas.width, Hc = teamCanvas.height;
    ctx.fillStyle = '#f8fafc'; ctx.fillRect(0, 0, Wc, Hc);
    ctx.fillStyle = hex(T.accent); ctx.fillRect(0, 0, Wc, 96);
    ctx.fillStyle = '#ffffff'; ctx.font = '700 52px Inter, system-ui, sans-serif'; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillText(cut(ctx, `Наша команда · ${name}`, Wc - 380), 40, 50);
    ctx.textAlign = 'right'; ctx.font = '500 34px Inter, system-ui, sans-serif';
    ctx.fillText(`в проекте: ${team.length}`, Wc - 40, 50);
    const per = team.length > 16 ? 12 : 8;
    const rows = Math.min(team.length > 16 ? 3 : 2, Math.ceil(team.length / per) || 1);
    const show = team.slice(0, per * rows);
    const cw = (Wc - 60) / per, rh = (Hc - 120) / rows;
    const r = Math.min(cw * 0.32, rh * 0.3);
    show.forEach((u, k) => {
      const col = k % per, row = Math.floor(k / per);
      const cx = 30 + cw * (col + 0.5), cy = 112 + rh * row + r + 14;
      ctx.save(); ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.closePath(); ctx.clip();
      const ph = photoOf(u.photo, () => drawTeam(team));
      if (ph && ph.ok) { try { ctx.drawImage(ph.img, cx - r, cy - r, r * 2, r * 2); } catch (e) { /* без фото */ } }
      else {
        ctx.fillStyle = `#${colorOf(u.uid || u.name).getHexString()}`; ctx.fillRect(cx - r, cy - r, r * 2, r * 2);
        ctx.fillStyle = '#ffffff'; ctx.textAlign = 'center'; ctx.font = `700 ${Math.round(r * 0.8)}px Inter, system-ui, sans-serif`;
        ctx.fillText(initials(u.name), cx, cy + 2);
      }
      ctx.restore();
      ctx.lineWidth = 6; ctx.strokeStyle = u.boss ? hex(T.accent) : '#e2e8f0'; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      ctx.fillStyle = '#0f172a'; ctx.textAlign = 'center'; ctx.font = `600 ${Math.round(Math.min(30, r * 0.42))}px Inter, system-ui, sans-serif`;
      ctx.fillText(cut(ctx, u.name || 'Участник', cw - 16), cx, cy + r + 30);
      if (u.boss) { ctx.fillStyle = '#64748b'; ctx.font = `500 ${Math.round(Math.min(24, r * 0.34))}px Inter, system-ui, sans-serif`; ctx.fillText('руководитель', cx, cy + r + 58); }
    });
    if (team.length > show.length) { ctx.fillStyle = '#64748b'; ctx.textAlign = 'right'; ctx.font = '500 30px Inter, system-ui, sans-serif'; ctx.fillText(`и ещё ${team.length - show.length}`, Wc - 40, Hc - 24); }
    if (!team.length) { ctx.fillStyle = '#64748b'; ctx.textAlign = 'center'; ctx.font = '500 40px Inter, system-ui, sans-serif'; ctx.fillText('Здесь появятся все, кто работает в проекте', Wc / 2, Hc / 2 + 40); }
    teamTex.needsUpdate = true;
  }
  drawTeam([]);

  // ---------- рабочие столы: первый — руководителя, в кабинете ----------
  const topMat = texMat('wood', 1, T.desk, { roughness: 0.45 }), bossMat = texMat('wood', 1, 0x8a5a36, { roughness: 0.4 });
  const desks = plan.desks.map((sp, i) => {
    const w = sp.boss ? Office.DESK.bossW : Office.DESK.w;
    const screenMat = new THREE.MeshStandardMaterial({ color: 0x0f172a, emissive: 0x3b82f6, emissiveIntensity: 0.08, roughness: 0.3 });
    const set = deskSet(w, sp.boss ? bossMat : topMat, screenMat, sp.boss);
    // стол стоит у сплошной стены, сидящий смотрит на неё
    set.group.position.set(sp.dx, 0, sp.dz); set.group.rotation.y = sp.rot;
    g.add(set.group);
    if (sp.boss) {
      // табличка на столе вместо надписи в воздухе: не налезает на имена и задачи
      const bp = textPlane('Руководитель', 0.62, 0.13, { bg: '#1e3a8a', color: '#ffffff', px: 600, weight: 600 });
      bp.rotation.x = -0.35; bp.position.set(-w / 2 + 0.5, 0.89, 0.42); set.group.add(bp);
      set.group.add(block(0.64, 0.04, 0.06, mat(0x172554), -w / 2 + 0.5, 0.77, 0.44));
    }
    const bx = sp.box;
    wall((bx.x1 + bx.x2) / 2, (bx.z1 + bx.z2) / 2, bx.x2 - bx.x1, bx.z2 - bx.z1);
    const fx = Math.sin(sp.face), fz = Math.cos(sp.face);
    return {
      i, cab: sp.cab, boss: sp.boss, face: sp.face, x: x + sp.dx, z: z + sp.dz, y,
      seat: { x: x + sp.seat.x, z: z + sp.seat.z }, sit: { x: x + sp.dx - fx * 0.9, z: z + sp.dz - fz * 0.9 }, mon: { x: x + sp.dx + fx * 0.3, z: z + sp.dz + fz * 0.3 },
      screen: screenMat, busy: false, tag: null, group: set.group,
    };
  });

  /** Мягкий пуф: через него можно пройти, как через стулья */
  function pouf(color) {
    const p = new THREE.Group();
    p.add(softBlock(0.5, 0.42, 0.5, mat(color, { roughness: 1 }), 0, 0.21, 0, { r: 0.12 }));
    return p;
  }
  // ---------- сиденья: ставятся без столкновений, через них можно пройти ----------
  const chairGroup = new THREE.Group(); g.add(chairGroup);
  for (const c of plan.chairs) {
    let o = null;
    if (c.kind === 'office') o = officeChair(0x334155);
    else if (c.kind === 'armchair' && c.zone === 'hall') o = F.armchair(0x1d4ed8);
    else if (c.kind === 'chair') o = F.chair();
    else if (c.kind === 'pouf') o = pouf(c.side ? 0xf59e0b : 0x14b8a6);
    if (!o) continue; // диваны и кресла чилл-зоны ставятся целиком ниже
    o.position.set(c.x, 0, c.z); o.rotation.y = c.rot; chairGroup.add(o);
  }

  // переговорная: длинный стол, экран на стене команды, растения
  const mt = plan.meetingTable;
  put([[F.table(mt.w, mt.d), mt.x, mt.z], [F.plant(1.6), plan.meeting.x1 + 0.6, plan.meeting.z2 - 0.6], [F.plant(1.4), plan.meeting.x1 + 0.6, plan.meeting.z1 + 0.7]]);
  g.add(box(3.2, 1.8, 0.08, mat(0x18181b), mt.x, 1.9, tw.z + 0.17));
  const mtv = textPlane('Переговорная', 3.0, 1.6, { bg: '#1e3a8a', color: '#ffffff', px: 120 });
  mtv.position.set(mt.x, 1.9, tw.z + 0.22); g.add(mtv);

  // зал презентаций: большой экран у окон, сцена, трибуна, растения
  const hs = plan.hallScreen;
  floorPatch({ x1: hs.x - 4.2, z1: hs.z - 2.6, x2: hs.x + 4.2, z2: hs.z + 0.2 }, mat(0x1e293b, { roughness: 1 }), 0.03);
  g.add(box(hs.w + 0.24, 3.4, 0.12, mat(0x18181b), hs.x, 2.4, hs.z));
  const hsv = textPlane('Зал презентаций', hs.w, 3.16, { bg: '#0f172a', color: '#93c5fd', px: 150 });
  hsv.rotation.y = Math.PI; hsv.position.set(hs.x, 2.4, hs.z - 0.07); g.add(hsv);
  for (const sx of [-1, 1]) g.add(block(0.12, 0.7, 0.12, mat(0x18181b), hs.x + sx * (hs.w / 2 - 0.5), 0, hs.z));
  wall(hs.x, hs.z, hs.w + 0.3, 0.3);
  put([[F.workDesk(0.9), hs.x + hs.w / 2 + 0.8, hs.z - 1.8, Math.PI], [F.plant(1.8), plan.hall.x1 + 0.6, hs.z - 0.2], [F.plant(1.8), plan.hall.x2 - 0.6, hs.z - 0.2], [F.plant(1.5), plan.hall.x1 + 0.6, plan.hall.z1 + 0.7]]);

  // кабинет руководителя: диван и столик для разговора, книжный шкаф, растения
  const cb = plan.cabinet, cs = plan.cabSofa;
  put([
    [F.rug(3.4, 2.2, 0x94a3b8), cs.x, cs.z + 1.1, 0, false], [F.sofa(0x1f2937, cs.len), cs.x, cs.z, cs.rot, false], [F.coffeeTable(1.2, 0.6), cs.x, cs.z + 1.35],
    [F.bookshelf(1.6), cb.x2 - 2.2, cb.z2 - 0.3, Math.PI], [F.plant(1.8), cb.x2 - 0.6, cb.z1 + 0.6], [F.floorLamp(), cb.x1 + 0.5, cb.z1 + 0.5],
  ]);
  // кабинеты сотрудников: растение и торшер в углу у окна
  for (const c of plan.cabins) if (!c.boss) {
    const front = c.wallX + c.dir * (c.rect.x2 - c.rect.x1);
    put([[F.plant(1.5), front - c.dir * 0.5, c.rect.z1 + 0.55], [F.floorLamp(), c.wallX + c.dir * 0.5, c.rect.z1 + 0.5]]);
  }

  // чилл-зона у кухни: уголки с диваном у окна и креслами, обеденный стол, кухня, растения, торшеры
  const ch = plan.chill;
  const lounge = [];
  plan.sofas.forEach((s, k) => {
    lounge.push([F.rug(3.8, 4.4, k ? 0xd6d3d1 : 0xcbd5e1), s.x - 1.8, s.z, 0, false], [F.sofa(k ? 0x475569 : 0x2563eb, s.len), s.x, s.z, s.rot, false], [F.coffeeTable(1.2, 0.6), s.x - 1.7, s.z, Math.PI / 2], [F.floorLamp(), s.x, s.z - 1.8]);
  });
  for (const a of plan.armchairs) lounge.push([F.armchair(T.accent), a.x, a.z, a.rot, false]);
  const dn = plan.dining;
  lounge.push([F.table(dn.w, dn.d), dn.x, dn.z]);
  const kz = plan.kitchen.z;
  const kx = plan.kitchen.x1;
  lounge.push([F.fridge(), kx + 0.4, kz - 0.05, Math.PI], [F.kitchen(2.4), kx + 2.2, kz, Math.PI], [F.kitchen(2.4), kx + 4.6, kz, Math.PI], [F.plant(1.8), ch.x2 - 0.6, kz - 0.2]);
  lounge.push([F.plant(1.8), ch.x2 - 0.6, ch.z1 + 0.6]);
  put(lounge);
  // игровые столики: стеклянная столешница на ножке, у каждого два пуфа друг напротив друга (этап 7)
  const glass = mat(0xbae6fd, { transparent: true, opacity: 0.45, roughness: 0.1, metalness: 0.1 });
  const gameTables = [];
  (plan.games || []).forEach((t, k) => {
    const gt = new THREE.Group();
    gt.add(block(0.08, 0.7, 0.08, mat(0x334155), 0, 0, 0));
    gt.add(block(0.5, 0.03, 0.5, mat(0x334155), 0, 0, 0));
    gt.add(block(t.w, 0.04, t.d, glass, 0, 0.7, 0));
    const tag = textPlane(`Игры · ${k + 1}`, 0.5, 0.1, { bg: '#0f766e', color: '#ffffff', px: 400, weight: 600 });
    tag.rotation.x = -Math.PI / 2; tag.position.set(0, 0.745, 0); gt.add(tag);
    gt.userData.size = [t.w, t.d];
    gameTables.push([gt, t.x, t.z]);
  });
  put(gameTables);
  const chillSign = textPlane('Чилл-зона и кухня', 3.6, 0.5, { bg: hex(T.accent), color: '#ffffff', px: 60 });
  chillSign.rotation.y = -Math.PI / 2; chillSign.position.set(ch.x2 - 0.05, 3.2, 0); g.add(chillSign);

  // растения вдоль окон открытой зоны
  const wk = plan.work;
  put([[F.plant(1.6), wk.x1 + 0.3, wk.z2 - 0.6], [F.plant(1.8), (wk.x1 + wk.x2) / 2, wk.z2 - 0.5], [F.plant(1.6), wk.x2 - 0.4, wk.z2 - 0.6]]);

  scene.add(g);

  const chairs = plan.chairs.map((c, i) => ({ i, x: x + c.x, z: z + c.z, y, rot: c.rot, zone: c.zone, kind: c.kind, game: c.game, side: c.side, cab: c.cab }));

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
    idx, level, y, x, z, W, D, desks, chairs, name, canvas, plan,
    elevator: { x: x + core.exit.x, z: z + core.exit.z },
    // по проходу вдоль стеклянных комнат: мимо столов и перегородок
    aisleX: x + plan.aisleX,
    corridorZ: z + core.exit.z,
    // где встать, чтобы смотреть на большой экран
    screenSpot: { x: x + scrX, z: z + wz + 2.2 },
    // где встать, чтобы рассмотреть стену команды
    teamSpot: { x: x + twCx, z: z + tw.z - 2.2 },
    // путь от лифта к столу в кабинете i (координаты сцены)
    cabinRoute: (i) => Office.cabinRoute(plan, i).map((q) => ({ x: x + q.x, z: z + q.z })),
    cabins: plan.cabins.map((c) => ({ i: c.i, boss: c.boss, rect: { x1: x + c.rect.x1, z1: z + c.rect.z1, x2: x + c.rect.x2, z2: z + c.rect.z2 } })),
    drawBoard, drawTeam, updateDoors, drawPlate: (i, name, st) => cabDoors[i] && drawPlate(cabDoors[i], name, st),
    setVisible(on) { g.visible = !!on; },
    dispose() {
      scene.remove(g);
      disposeGroup(g);
      for (const t of textures) t.dispose();
      gm.dispose();
      for (const d of desks) d.screen.dispose();
      for (const r of mine) { const i = walls.indexOf(r); if (i >= 0) walls.splice(i, 1); }
    },
  };
}
