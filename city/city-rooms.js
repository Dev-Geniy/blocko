// Офис проекта на этаже стеклянного бизнес-центра (второй этаж, над ресепшеном).
// Детали строятся сразу, но показываются, только когда герой на этом этаже: так дешевле.
// Только картинка и геометрия; кто где сидит, решает office-app.js.
import { THREE, mat, texMat, box, softBlock, block, textPlane, disposeGroup, colorOf } from './city-kit.js';
import * as F from './city-furniture.js';
import { makeOfficeNewYear } from './new-year.js';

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
  neck: new THREE.BoxGeometry(0.05, 0.36, 0.022),
  foot: new THREE.CylinderGeometry(0.12, 0.13, 0.014, 28),
  mon: new THREE.BoxGeometry(0.84, 0.5, 0.022),
  monBack: new THREE.BoxGeometry(0.56, 0.32, 0.03),
  monScr: new THREE.PlaneGeometry(0.81, 0.455),
  seat: new THREE.BoxGeometry(0.52, 0.08, 0.5),
  back: new THREE.BoxGeometry(0.5, 0.6, 0.07),
  pole: new THREE.CylinderGeometry(0.03, 0.03, 0.38, 8),
  star: new THREE.CylinderGeometry(0.3, 0.3, 0.04, 5),
  mug: new THREE.CylinderGeometry(0.045, 0.04, 0.1, 10),
  lamp: new THREE.ConeGeometry(0.1, 0.14, 10, 1, true),
};
for (const geo of Object.values(G)) geo.userData.shared = true;
const mesh = (geo, m, x, y, z, cast = true) => { const o = new THREE.Mesh(geo, m); o.position.set(x, y, z); o.castShadow = cast; o.receiveShadow = true; return o; };

// ---------- экран рабочего компьютера: заставка Blocko и «в работе» ----------
let screenTex = null;
function roundRect(c, x, y, w, h, r) { c.beginPath(); c.moveTo(x + r, y); c.arcTo(x + w, y, x + w, y + h, r); c.arcTo(x + w, y + h, x, y + h, r); c.arcTo(x, y + h, x, y, r); c.arcTo(x, y, x + w, y, r); c.closePath(); }
/** Логотип Blocko: синий квадрат со слоями */
function drawLogo(c, x, y, s) {
  const g = c.createLinearGradient(x, y, x + s, y + s); g.addColorStop(0, '#3b82f6'); g.addColorStop(1, '#1d4ed8');
  c.fillStyle = g; roundRect(c, x, y, s, s, s * 0.24); c.fill();
  c.strokeStyle = '#ffffff'; c.lineWidth = s * 0.07; c.lineJoin = 'round'; c.lineCap = 'round';
  const cx = x + s / 2, w = s * 0.3, h = s * 0.15;
  c.beginPath(); c.moveTo(cx, y + s * 0.24); c.lineTo(cx + w, y + s * 0.24 + h); c.lineTo(cx, y + s * 0.24 + 2 * h); c.lineTo(cx - w, y + s * 0.24 + h); c.closePath(); c.stroke();
  for (const dy of [0.56, 0.7]) { c.beginPath(); c.moveTo(cx - w, y + s * dy); c.lineTo(cx, y + s * dy + h); c.lineTo(cx + w, y + s * dy); c.stroke(); }
}
export function screenTextures() {
  if (screenTex) return screenTex;
  const W = 640, H = 360;
  const make = (draw) => {
    const cv = document.createElement('canvas'); cv.width = W; cv.height = H;
    draw(cv.getContext('2d'));
    const t = new THREE.CanvasTexture(cv); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4;
    return t;
  };
  const saver = make((c) => {
    const g = c.createRadialGradient(W * 0.5, H * 0.42, 20, W * 0.5, H * 0.5, W * 0.65);
    g.addColorStop(0, '#1e3a8a'); g.addColorStop(0.55, '#0f172a'); g.addColorStop(1, '#020617');
    c.fillStyle = g; c.fillRect(0, 0, W, H);
    // мягкие световые пятна, как на заставке ноутбука
    for (const [x, y, r, col] of [[W * 0.18, H * 0.85, 160, 'rgba(59,130,246,0.25)'], [W * 0.86, H * 0.12, 140, 'rgba(139,92,246,0.22)']]) {
      const s = c.createRadialGradient(x, y, 0, x, y, r); s.addColorStop(0, col); s.addColorStop(1, 'rgba(0,0,0,0)'); c.fillStyle = s; c.fillRect(0, 0, W, H);
    }
    drawLogo(c, W / 2 - 52, H / 2 - 92, 104);
    c.textAlign = 'center'; c.textBaseline = 'alphabetic';
    c.font = '700 46px Inter, system-ui, sans-serif';
    const tw = c.measureText('Blocko').width, ow = c.measureText(' Office').width, x0 = W / 2 - (tw + ow) / 2;
    c.textAlign = 'left';
    c.fillStyle = '#ffffff'; c.fillText('Blocko', x0, H / 2 + 66);
    c.fillStyle = '#60a5fa'; c.fillText(' Office', x0 + tw, H / 2 + 66);
    c.textAlign = 'center'; c.font = '500 17px Inter, system-ui, sans-serif'; c.fillStyle = 'rgba(203,213,225,0.75)';
    c.fillText('blocko.cloud', W / 2, H / 2 + 100);
  });
  const work = make((c) => {
    c.fillStyle = '#f8fafc'; c.fillRect(0, 0, W, H);
    c.fillStyle = '#ffffff'; c.fillRect(0, 0, W, 40); c.fillStyle = '#e2e8f0'; c.fillRect(0, 40, W, 2);
    drawLogo(c, 14, 8, 24);
    c.fillStyle = '#0f172a'; c.font = '700 16px Inter, system-ui, sans-serif'; c.textAlign = 'left'; c.fillText('Blocko', 46, 26);
    const cols = ['#3b82f6', '#f59e0b', '#10b981', '#8b5cf6'];
    cols.forEach((col, i) => {
      const x = 16 + i * 156;
      c.fillStyle = '#eef2f7'; roundRect(c, x, 56, 144, 290, 12); c.fill();
      c.fillStyle = col; roundRect(c, x + 12, 68, 56, 10, 5); c.fill();
      for (let k = 0; k < 4 - (i % 2); k++) {
        c.fillStyle = '#ffffff'; roundRect(c, x + 10, 90 + k * 62, 124, 52, 9); c.fill();
        c.fillStyle = '#cbd5e1'; roundRect(c, x + 20, 102 + k * 62, 90 - (k * 17) % 40, 8, 4); c.fill();
        c.fillStyle = '#e2e8f0'; roundRect(c, x + 20, 118 + k * 62, 60, 7, 3.5); c.fill();
        c.fillStyle = col; c.beginPath(); c.arc(x + 118, 130 + k * 62, 6, 0, Math.PI * 2); c.fill();
      }
    });
  });
  screenTex = { saver, work };
  return screenTex;
}

/** Рабочее место: стол, монитор, клавиатура, кресло (кресло со стороны +z, человек смотрит на −z) */
function deskSet(w, topMat, screenMat, boss) {
  const t = new THREE.Group();
  const dark = mat(0x3f3f46), metal = mat(0x71717a, { metalness: 0.5, roughness: 0.4 });
  const top = softBlock(w, 0.05, 1.0, topMat, 0, 0.72, 0, { r: 0.02 }); t.add(top);
  for (const sx of [-1, 1]) t.add(mesh(G.leg, metal, sx * (w / 2 - 0.08), 0.36, 0));
  t.add(box(w - 0.2, 0.4, 0.03, dark, 0, 0.5, -0.46, { cast: false }));
  // монитор: тонкая рамка, алюминиевая ножка и круглое основание; на экране заставка Blocko
  const alu = mat(0xc7cbd1, { metalness: 0.6, roughness: 0.3 });
  t.add(mesh(G.foot, alu, 0, 0.752, -0.34));
  const neck = mesh(G.neck, alu, 0, 0.94, -0.37); neck.rotation.x = -0.12; t.add(neck);
  t.add(mesh(G.monBack, mat(0x1f2937, { roughness: 0.5 }), 0, 1.22, -0.326));
  t.add(mesh(G.mon, mat(0x0b0f19, { roughness: 0.35 }), 0, 1.25, -0.3));
  const scr = new THREE.Mesh(G.monScr, screenMat); scr.position.set(0, 1.25, -0.288); t.add(scr);
  t.add(mesh(G.kb, mat(0xd4d4d8, { roughness: 0.5 }), 0, 0.76, 0.05, false));
  t.add(mesh(G.mouse, mat(0xd4d4d8, { roughness: 0.5 }), 0.38, 0.76, 0.05, false));
  t.add(mesh(G.mug, mat(boss ? 0x1e3a8a : 0xffffff), -w / 2 + 0.25, 0.82, -0.05, false));
  if (boss) {
    t.add(mesh(G.stand, metal, w / 2 - 0.3, 0.92, -0.3));
    const lp = mesh(G.lamp, mat(0xfff1c1, { emissive: 0xfff1c1, emissiveIntensity: 0.6 }), w / 2 - 0.3, 1.1, -0.25, false); lp.rotation.x = 0.5; t.add(lp);
  }
  // кресло
  const chair = new THREE.Group(); chair.position.set(0, 0, 0.85);
  const fabric = mat(boss ? 0x1f2937 : 0x334155);
  chair.add(mesh(G.star, dark, 0, 0.04, 0)); chair.add(mesh(G.pole, metal, 0, 0.25, 0));
  const seat = mesh(G.seat, fabric, 0, 0.48, 0), back = mesh(G.back, fabric, 0, 0.85, 0.25);
  chair.add(seat); chair.add(back);
  t.add(chair);
  return { group: t, screen: scr, top, fabric: [seat, back] };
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
export function buildRoom(scene, walls, idx, { name, seats, theme = 'light', tower, seed = '' }) {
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
  let nyDecor = null; // новогоднее оформление внутри, строится в сезон
  const textures = [];
  const wall = (cx, cz, w, d, tall) => { const r = { x1: x + cx - w / 2, z1: z + cz - d / 2, x2: x + cx + w / 2, z2: z + cz + d / 2, lv: level, room: idx }; if (tall) r.tall = true; walls.push(r); mine.push(r); };
  // кресла, диваны и пуфы: сквозь них пройти можно (на них садятся), но GPS ведёт мимо
  const navSoft = [];
  const put = (list) => {
    for (const r of F.arrange(g, list, { ox: x, oz: z })) { r.lv = level; r.room = idx; walls.push(r); mine.push(r); }
    for (const [thing, px, pz, rot = 0, collide = true] of list) {
      const [w, d] = thing.userData.size || [0, 0];
      if (collide || !w || !d || thing.userData.pass) continue;
      const turned = Math.abs(Math.sin(rot)) > 0.5, hw = (turned ? d : w) / 2, hd = (turned ? w : d) / 2;
      navSoft.push({ x1: x + px - hw, z1: z + pz - hd, x2: x + px + hw, z2: z + pz + hd });
    }
  };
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
  g.add(block(wallW + 0.06, 0.12, 0.33, mat(T.accent), wallCx, 0, wz, { cast: false }));
  wall(wallCx, wz, wallW, 0.4, true);
  const plate = textPlane(`${Office.floorLabel(idx)} · ${name}`, 7.2, 0.8, { bg: hex(T.accent), color: '#ffffff' });
  plate.position.set(bw.x1 + 4.6, 3.95, wz + 0.14); g.add(plate);
  const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 512;
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  textures.push(tex);
  const scrW = 6.25, scrH = 2.5, scrX = plan.screenX;
  const scrFrame = mat(0x18181b);
  g.add(box(scrW + 0.24, scrH + 0.24, 0.1, scrFrame, scrX, 2.0, wz + 0.17));
  // сенсорная панель управления — нижняя часть рамки: на ней стрелки и что сейчас на экране
  const scrPanel = { h: 0.2, y: 2.0 - (scrH + 0.24) / 2 - 0.1 };
  g.add(box(scrW + 0.24, scrPanel.h, 0.1, scrFrame, scrX, scrPanel.y, wz + 0.17));
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(scrW, scrH), new THREE.MeshBasicMaterial({ map: tex }));
  screen.position.set(scrX, 2.0, wz + 0.225); g.add(screen);
  // войлочные панели гасят эхо: под табличкой и справа от экрана
  const felt = [mat(0x94a3b8, { roughness: 1 }), mat(0xbfdbfe, { roughness: 1 }), mat(0x64748b, { roughness: 1 })];
  const panelXs = [];
  for (let px = bw.x1 + 1.2; px < scrX - scrW / 2 - 1; px += 1.4) panelXs.push(px);
  for (let px = scrX + scrW / 2 + 1.6; px < bw.x2 - 0.8; px += 1.4) panelXs.push(px);
  panelXs.forEach((px, k) => g.add(box(1.2, 1.2, 0.06, felt[k % 3], px, 1.8, wz + 0.16, { cast: false })));
  put([[F.plant(1.6), scrX - scrW / 2 - 0.7, wz + 0.6], [F.plant(1.6), scrX + scrW / 2 + 0.7, wz + 0.6]]);

  // ---------- свой фасад этажа: офис внутри может быть больше здания снаружи ----------
  // Пока вы на этаже, башня спрятана: вокруг — только стекло от пола до потолка и город за ним.
  {
    const FHH = Office.TOWER.FH - Office.TOWER.SLAB;
    g.add(box(W + 0.4, 0.3, D + 0.4, mat(0xd6d3d1), 0, -0.15, 0, { cast: false }));
    const pane = new THREE.MeshStandardMaterial({ color: 0xdbeafe, transparent: true, opacity: 0.12, roughness: 0.05, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide });
    const mull = mat(0x334155, { metalness: 0.5, roughness: 0.35 });
    const sides = [[W, 0, -D / 2, false], [W, 0, D / 2, false], [D, -W / 2, 0, true], [D, W / 2, 0, true]];
    for (const [len, px, pz, alongZ] of sides) {
      const glassM = new THREE.Mesh(new THREE.PlaneGeometry(len, FHH), pane);
      glassM.position.set(px, FHH / 2, pz); if (alongZ) glassM.rotation.y = Math.PI / 2; glassM.renderOrder = 3; g.add(glassM);
      const sz = (a, b, c) => (alongZ ? [c, b, a] : [a, b, c]);
      g.add(box(...sz(len, 0.12, 0.16), mull, px, 0.06, pz, { cast: false }));
      g.add(box(...sz(len, 0.1, 0.16), mull, px, FHH - 0.05, pz, { cast: false }));
      const posts = Math.max(1, Math.round(len / 3));
      for (let k = 0; k <= posts; k++) {
        const t = -len / 2 + (len * k) / posts;
        g.add(box(0.1, FHH, 0.1, mull, alongZ ? px : px + t, FHH / 2, alongZ ? pz + t : pz, { cast: false }));
      }
      wall(px, pz, alongZ ? 0.4 : len, alongZ ? len : 0.4, true);
    }
    // шахта лифта с дверями в зал
    g.add(block(core.x2 - core.x1, FHH, core.z2 - core.z1, mat(0x94a3b8), core.cx, 0, core.cz));
    g.add(block(0.06, 2.5, 1.9, mat(0xcbd5e1, { metalness: 0.75, roughness: 0.25 }), core.x2 + 0.03, 0, core.cz));
    for (const dz of [-1.0, 1.0]) g.add(block(0.08, 2.7, 0.12, mull, core.x2 + 0.04, 0, core.cz + dz));
    const liftNo = textPlane(Office.floorLabel(idx), 1.4, 0.32, { bg: '#0f172a', color: '#93c5fd' });
    liftNo.rotation.y = Math.PI / 2; liftNo.position.set(core.x2 + 0.07, 2.9, core.cz); g.add(liftNo);
    wall(core.cx, core.cz, core.x2 - core.x1, core.z2 - core.z1, true);
  }

  // ---------- навигация на полу: наклейки-стрелки на развилках и синяя линия главного прохода ----------
  {
    const trw = (v, args) => { let t = window.BlockoI18n ? window.BlockoI18n.t(v) : v; (args || []).forEach((a, k) => { t = t.replace(`{${k}}`, a); }); return t; };
    const TONE = { blue: '#2563eb', teal: '#0f766e', navy: '#1e3a8a', amber: '#b45309' };
    const WF = Office.wayfinding(plan);
    for (const sg of WF.signs) {
      const c = document.createElement('canvas'); c.width = 1024; c.height = 224;
      const ctx = c.getContext('2d');
      ctx.fillStyle = TONE[sg.tone] || TONE.blue; roundRect(ctx, 6, 6, 1012, 212, 40); ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 8; roundRect(ctx, 18, 18, 988, 188, 32); ctx.stroke();
      // стрелка вперёд (вправо по наклейке = по направлению)
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.moveTo(60, 82); ctx.lineTo(130, 82); ctx.lineTo(130, 46); ctx.lineTo(200, 112); ctx.lineTo(130, 178); ctx.lineTo(130, 142); ctx.lineTo(60, 142); ctx.closePath(); ctx.fill();
      ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
      let fs = 76; const txt = trw(sg.text, sg.args);
      do { ctx.font = `800 ${fs}px Inter, system-ui, sans-serif`; fs -= 4; } while (ctx.measureText(txt).width > 770 && fs > 34);
      ctx.fillText(txt, 228, 116);
      const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; textures.push(t);
      const m = new THREE.Mesh(new THREE.PlaneGeometry(3.0, 0.66), new THREE.MeshBasicMaterial({ map: t, transparent: true, depthWrite: false }));
      m.rotation.x = -Math.PI / 2;
      const holder = new THREE.Group(); holder.add(m);
      holder.position.set(sg.x, 0.04, sg.z); holder.rotation.y = Math.atan2(-sg.dz, sg.dx);
      holder.userData.zone = 'open'; m.renderOrder = 1;
      g.add(holder);
    }
    // линия на полу: синяя лента вдоль главного прохода
    const tapeM = mat(0x3b82f6, { roughness: 0.6, emissive: 0x1d4ed8, emissiveIntensity: 0.25 });
    for (let k = 1; k < WF.tape.length; k++) {
      const a = WF.tape[k - 1], b = WF.tape[k], len = Math.hypot(b.x - a.x, b.z - a.z);
      if (len < 0.1) continue;
      const strip = box(Math.abs(b.x - a.x) > 0.01 ? len : 0.1, 0.004, Math.abs(b.x - a.x) > 0.01 ? 0.1 : len, tapeM, (a.x + b.x) / 2, 0.034, (a.z + b.z) / 2, { cast: false });
      strip.userData.zone = 'open'; g.add(strip);
    }
    // схема этажа «Вы здесь» на шахте лифта, как в бизнес-центрах
    const PW = 1024, PH = Math.round(PW * D / W) + 120;
    const pc = document.createElement('canvas'); pc.width = PW; pc.height = PH;
    const px = pc.getContext('2d');
    const sx = (v) => ((v + W / 2) / W) * PW, sz = (v) => 110 + ((v + D / 2) / D) * (PH - 120);
    px.fillStyle = '#0f172a'; px.fillRect(0, 0, PW, PH);
    px.fillStyle = '#ffffff'; px.font = '800 52px Inter, system-ui, sans-serif'; px.textBaseline = 'middle'; px.fillText(trw('Схема этажа'), 30, 56);
    px.fillStyle = '#94a3b8'; px.font = '500 30px Inter, system-ui, sans-serif'; px.textAlign = 'right'; px.fillText(`${Office.floorLabel(idx)} · ${name}`.slice(0, 40), PW - 30, 58); px.textAlign = 'left';
    const rr = (r, fill, label, size = 26) => {
      const x1 = sx(r.x1), z1 = sz(r.z1), w = sx(r.x2) - x1, h = sz(r.z2) - z1;
      px.fillStyle = fill; px.fillRect(x1 + 1, z1 + 1, w - 2, h - 2);
      if (!label) return;
      px.fillStyle = '#ffffff'; px.font = `700 ${size}px Inter, system-ui, sans-serif`; px.textAlign = 'center';
      let t = label; while (px.measureText(t).width > w - 6 && t.length > 2) t = t.slice(0, -2) + '…';
      px.fillText(t, x1 + w / 2, z1 + h / 2); px.textAlign = 'left';
    };
    rr({ x1: -W / 2, z1: -D / 2, x2: W / 2, z2: D / 2 }, '#334155');
    rr(plan.meeting, '#0f766e', trw('Переговорная'));
    rr(plan.hall, '#1e293b', trw('Зал презентаций'));
    rr(plan.chill, '#b45309', trw('Чилл-зона'));
    rr(plan.work, '#475569', trw('Свободная зона'));
    for (const c of plan.cabins) rr(c.rect, c.boss ? '#1e3a8a' : '#2563eb', c.boss ? trw('Директор') : String(c.no), c.boss ? 26 : 30);
    rr(core, '#64748b', trw('Лифт'), 22);
    const yx = sx(core.exit.x), yz = sz(core.exit.z);
    px.fillStyle = '#ef4444'; px.beginPath(); px.arc(yx, yz, 16, 0, Math.PI * 2); px.fill();
    px.fillStyle = '#fecaca'; px.font = '800 28px Inter, system-ui, sans-serif'; px.fillText(trw('Вы здесь'), yx + 24, yz + 2);
    const pt = new THREE.CanvasTexture(pc); pt.colorSpace = THREE.SRGBColorSpace; pt.anisotropy = 8; textures.push(pt);
    const bw0 = core.x2 - core.x1 - 0.4, bh0 = bw0 * PH / PW;
    const board = new THREE.Mesh(new THREE.PlaneGeometry(bw0, bh0), new THREE.MeshBasicMaterial({ map: pt }));
    board.position.set(core.cx, Math.max(1.0 + bh0 / 2, 1.75), core.z2 + 0.03); g.add(board);
  }

  // ---------- стеклянные перегородки, двери с табличками ----------
  const gm = glassMat();
  const frame = mat(0x334155, { metalness: 0.4, roughness: 0.4 });
  // ---------- тонировка стёкол: у переговорной, зала и директора — своё стекло, его затемняют изнутри ----------
  // ключи: meeting, hall, c0 (дверь директора), street (окна директора на улицу); перегородка между залом и переговорной — обоих
  const TINT_ROOMS = { meeting: plan.meeting, hall: plan.hall };
  const tintMats = new Map(); // 'meeting' | 'hall' | 'meeting+hall' | 'c0' → материал
  const tintMat = (keys) => {
    const k = keys.join('+');
    if (!k) return gm;
    if (!tintMats.has(k)) tintMats.set(k, glassMat());
    return tintMats.get(k);
  };
  /** Какие комнаты с тонировкой ограждает отрезок стекла (лежит на краю их прямоугольника) */
  const tintKeysOf = (sg) => {
    const e = 0.06, out = [];
    for (const [k, r] of Object.entries(TINT_ROOMS)) {
      if (!r) continue;
      const vert = Math.abs(sg.x1 - sg.x2) < e;
      const onX = vert && (Math.abs(sg.x1 - r.x1) < e || Math.abs(sg.x1 - r.x2) < e) && Math.min(sg.z1, sg.z2) >= r.z1 - e && Math.max(sg.z1, sg.z2) <= r.z2 + e;
      const onZ = !vert && (Math.abs(sg.z1 - r.z1) < e || Math.abs(sg.z1 - r.z2) < e) && Math.min(sg.x1, sg.x2) >= r.x1 - e && Math.max(sg.x1, sg.x2) <= r.x2 + e;
      if (onX || onZ) out.push(k);
    }
    return out;
  };
  /** Стекло вдоль переговорной и зала режем на границе комнат: у каждой части — своя тонировка */
  const glassSegs = [];
  for (const sg of plan.glass) {
    const cut = plan.hall && Math.abs(sg.x1 - sg.x2) < 0.06 ? plan.hall.z1 : null;
    if (cut != null && Math.min(sg.z1, sg.z2) < cut - 0.05 && Math.max(sg.z1, sg.z2) > cut + 0.05) {
      glassSegs.push({ ...sg, z1: Math.min(sg.z1, sg.z2), z2: cut }, { ...sg, z1: cut, z2: Math.max(sg.z1, sg.z2) });
    } else glassSegs.push(sg);
  }
  const GH = 3.0;
  // сплошные стены, к которым стоят кабинеты: с обеих сторон на них висят календарь, задачи, часы, картина
  const spineMat = mat(T.wall);
  // цветной кант по верху стены: заметно шире и выше самой стены и без теней — иначе тонкая полоска мерцает
  const kantMat = mat(T.accent);
  const kant = (w, d, kx, kz) => block(w, 0.14, d, kantMat, kx, GH + 0.09, kz, { cast: false });
  for (const sp of plan.spines) {
    const len = sp.z2 - sp.z1, cz = (sp.z1 + sp.z2) / 2;
    g.add(block(0.24, GH + 0.2, len, spineMat, sp.x, 0, cz));
    g.add(kant(0.32, len + 0.06, sp.x, cz)); // кант шире стены на 4 см с каждой стороны и выше на 3 см: грани не мерцают
    wall(sp.x, cz, 0.3, len, true);
  }
  // сплошные стены (у руководителя — южная до двери): толщина внутрь кабинета, на ней висят вещи
  const walnut = texMat('wood', 2, 0x5b3a26, { roughness: 0.55 });
  for (const s of plan.solid || []) {
    if (Math.abs(s.x2 - s.x1) < 1e-6) {
      // вертикальная: стена посередине линии, как стена блока кабинетов
      const len = s.z2 - s.z1, cz = (s.z1 + s.z2) / 2;
      if (len < 0.05) continue;
      g.add(block(0.24, GH + 0.2, len, mat(T.wall), s.x1, 0, cz));
      g.add(kant(0.32, len + 0.06, s.x1, cz));
      wall(s.x1, cz, 0.3, len, true);
      continue;
    }
    const len = s.x2 - s.x1, cx = (s.x1 + s.x2) / 2;
    g.add(block(len, GH + 0.2, 0.26, mat(T.wall), cx, 0, s.z1 - 0.13));
    g.add(kant(len + 0.06, 0.34, cx, s.z1 - 0.13));
    wall(cx, s.z1 - 0.13, len, 0.3, true);
  }
  for (const s of glassSegs) {
    const len = Math.hypot(s.x2 - s.x1, s.z2 - s.z1);
    if (len < 0.05) continue;
    const along = Math.abs(s.x2 - s.x1) > Math.abs(s.z2 - s.z1); // вдоль x
    const cx = (s.x1 + s.x2) / 2, cz = (s.z1 + s.z2) / 2;
    const sz = (w, h, d) => (along ? [w, h, d] : [d, h, w]);
    const pane = new THREE.Mesh(new THREE.BoxGeometry(...sz(len, GH, 0.04)), tintMat(tintKeysOf(s)));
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
  // дверь углового кабинета руководителя стоит поперёк (вдоль x) — та же створка, повёрнутая на 90°
  const cabDoors = plan.cabins.map((c) => {
    if (c.door.axis === 'x') return xDoor(c);
    const d = c.door, len = d.z2 - d.z1, cz = (d.z1 + d.z2) / 2, out = d.out || c.dir;
    g.add(box(0.1, 0.1, len + 0.1, frame, d.x, GH, cz, { cast: false }));
    const leaf = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.BoxGeometry(0.03, GH - 0.12, len), c.boss ? tintMat(['c0']) : gm); pane.position.y = (GH - 0.12) / 2; pane.renderOrder = 2; // у директора — своя тонировка
    leaf.add(pane);
    leaf.add(box(0.05, GH - 0.12, 0.05, frame, 0, (GH - 0.12) / 2, -len / 2 + 0.03, { cast: false }));
    leaf.add(box(0.05, GH - 0.12, 0.05, frame, 0, (GH - 0.12) / 2, len / 2 - 0.03, { cast: false }));
    leaf.add(box(0.04, 0.5, 0.04, mat(0xd4d4d8, { metalness: 0.7, roughness: 0.3 }), out * 0.05, 1.05, (d.slide || 1) * (len / 2 - 0.25), { cast: false }));
    const off = out * 0.07; // створка едет снаружи перед стеклом
    leaf.position.set(d.x + off, 0, cz); g.add(leaf);
    // закрытая дверь — стена; открытая — проход
    const r = { x1: x + d.x - 0.1, z1: z + d.z1, x2: x + d.x + 0.1, z2: z + d.z2, lv: level, room: idx, door: true, cab: c.i, off: false };
    walls.push(r); mine.push(r);
    // табличка: снаружи над дверью
    const pc = document.createElement('canvas'); pc.width = 1024; pc.height = 192; // вдвое чётче
    const pt = new THREE.CanvasTexture(pc); pt.colorSpace = THREE.SRGBColorSpace; textures.push(pt);
    const plateM = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.36), new THREE.MeshBasicMaterial({ map: pt, transparent: true, alphaTest: 0.05 }));
    plateM.rotation.y = out * Math.PI / 2;
    plateM.position.set(d.x + out * 0.08, GH - 0.3, cz); g.add(plateM);
    plateM.userData.frame = true; plateM.renderOrder = 1; // видно из коридора всегда; рисуется раньше стёкол — тонировка её закрывает
    return { i: c.i, c, leaf, r, cz, len, open: 0, base: cz, slide: d.slide || 1, canvas: pc, tex: pt, plate: { name: '', st: '' }, plateM, back: { x: -out * 0.006, z: 0 } };
  });
  function xDoor(c) {
    const d = c.door, len = d.x2 - d.x1, cx = (d.x1 + d.x2) / 2;
    g.add(box(len + 0.1, 0.1, 0.1, frame, cx, GH, d.z, { cast: false }));
    const leaf = new THREE.Group();
    const pane = new THREE.Mesh(new THREE.BoxGeometry(len, GH - 0.12, 0.03), gm); pane.position.y = (GH - 0.12) / 2; pane.renderOrder = 2;
    leaf.add(pane);
    leaf.add(box(0.05, GH - 0.12, 0.05, frame, -len / 2 + 0.03, (GH - 0.12) / 2, 0, { cast: false }));
    leaf.add(box(0.05, GH - 0.12, 0.05, frame, len / 2 - 0.03, (GH - 0.12) / 2, 0, { cast: false }));
    leaf.add(box(0.04, 0.5, 0.04, mat(0xd4d4d8, { metalness: 0.7, roughness: 0.3 }), -len / 2 + 0.25, 1.05, 0.05, { cast: false }));
    const xo = d.out || 1;
    leaf.position.set(cx, 0, d.z + xo * 0.07); g.add(leaf);
    const r = { x1: x + d.x1, z1: z + d.z - 0.1, x2: x + d.x2, z2: z + d.z + 0.1, lv: level, room: idx, door: true, cab: c.i, off: false };
    walls.push(r); mine.push(r);
    const pc = document.createElement('canvas'); pc.width = 1024; pc.height = 192; // вдвое чётче
    const pt = new THREE.CanvasTexture(pc); pt.colorSpace = THREE.SRGBColorSpace; textures.push(pt);
    const plateM = new THREE.Mesh(new THREE.PlaneGeometry(1.9, 0.36), new THREE.MeshBasicMaterial({ map: pt, transparent: true, alphaTest: 0.05 }));
    if (xo < 0) plateM.rotation.y = Math.PI;
    plateM.position.set(cx, GH - 0.3, d.z + xo * 0.08); g.add(plateM); // табличка смотрит в проход
    plateM.userData.frame = true; plateM.renderOrder = 1;
    // створка уезжает на запад, к стеклу между кабинетами
    return { i: c.i, c, leaf, r, cz: d.z, cx, len, open: 0, base: cx, axis: 'x', canvas: pc, tex: pt, plate: { name: '', st: '' }, plateM, back: { x: 0, z: -xo * 0.006 } };
  }
  /** Табличка на двери: имя хозяина и статус лампочкой (зелёный — свободен, красный — не беспокоить, серый — нет на месте) */
  function drawPlate(dd, name, st, mine = false) {
    if (dd.plate.name === name && dd.plate.st === st && dd.plate.mine === mine) return;
    dd.plate = { name, st, mine };
    // свой кабинет: табличка светится зелёным ореолом, видно издалека
    if (mine && !dd.glow) {
      dd.glow = new THREE.Mesh(new THREE.PlaneGeometry(2.25, 0.62), new THREE.MeshBasicMaterial({ color: 0x22c55e, transparent: true, opacity: 0.5, depthWrite: false, blending: THREE.AdditiveBlending }));
      dd.glow.rotation.copy(dd.plateM.rotation);
      dd.glow.position.set(dd.plateM.position.x + dd.back.x, dd.plateM.position.y, dd.plateM.position.z + dd.back.z);
      dd.glow.renderOrder = 1.5; g.add(dd.glow); // тоже до стёкол, иначе ореол просвечивает сквозь тонировку
    }
    if (dd.glow) dd.glow.visible = mine;
    // рисуем в координатах 512×96, холст вдвое больше — буквы чёткие
    const ctx = dd.canvas.getContext('2d');
    ctx.setTransform(dd.canvas.width / 512, 0, 0, dd.canvas.height / 96, 0, 0);
    ctx.clearRect(0, 0, 512, 96);
    const trp = (v) => (window.BlockoI18n ? window.BlockoI18n.t(v) : v);
    const boss = !!dd.c.boss;
    // основа: светлая табличка со скруглёнными углами и тонкой рамкой (своя — зелёная)
    ctx.fillStyle = mine ? '#f0fdf4' : '#ffffff';
    ctx.beginPath(); ctx.roundRect(2, 2, 508, 92, 16); ctx.fill();
    ctx.lineWidth = mine ? 4 : 2; ctx.strokeStyle = mine ? '#22c55e' : boss ? '#d4b06a' : '#cbd5e1';
    ctx.beginPath(); ctx.roundRect(mine ? 4 : 3, mine ? 4 : 3, mine ? 504 : 506, mine ? 88 : 90, 15); ctx.stroke();
    // номер кабинета (у директора — звезда) в квадрате слева, как в бизнес-центрах
    const badge = boss ? '★' : String(dd.c.no != null ? dd.c.no : dd.i);
    const bg = ctx.createLinearGradient(12, 12, 84, 84);
    bg.addColorStop(0, boss ? '#1e3a8a' : '#3b82f6'); bg.addColorStop(1, boss ? '#0f172a' : '#1d4ed8');
    ctx.fillStyle = bg; ctx.beginPath(); ctx.roundRect(12, 12, 72, 72, 14); ctx.fill();
    ctx.fillStyle = boss ? '#f5e6c4' : '#ffffff'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.font = `800 ${badge.length > 2 ? 30 : 40}px Inter, system-ui, sans-serif`; ctx.fillText(badge, 48, 50);
    // имя и подпись
    const role = boss ? trp('Директор') : trp('Кабинет {0}').replace('{0}', badge);
    ctx.textAlign = 'left'; ctx.fillStyle = '#0f172a'; ctx.font = '700 34px Inter, system-ui, sans-serif';
    ctx.fillText(cut(ctx, name || role, 330), 100, name ? 36 : 49);
    if (name) {
      ctx.fillStyle = mine ? '#15803d' : '#64748b'; ctx.font = `${mine ? 700 : 500} 22px Inter, system-ui, sans-serif`;
      ctx.fillText(cut(ctx, mine ? trp('Ваш кабинет') : boss ? trp('директор') : role, 330), 100, 70);
    }
    // статус лампочкой: мягкий ореол, белое кольцо, цвет
    const lamp = { free: '#22c55e', busy: '#f59e0b', dnd: '#ef4444', away: '#a1a1aa' }[st] || '#a1a1aa';
    ctx.globalAlpha = 0.22; ctx.fillStyle = lamp; ctx.beginPath(); ctx.arc(468, 48, 24, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.arc(468, 48, 17, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = lamp; ctx.beginPath(); ctx.arc(468, 48, 13, 0, Math.PI * 2); ctx.fill();
    dd.tex.needsUpdate = true;
  }
  cabDoors.forEach((dd) => drawPlate(dd, '', 'away'));
  /**
   * Двери за кадр: открываются, когда рядом кто-то, кому можно войти (people — [{ x, z, uid }] в координатах сцены).
   * locked(i, uid) — дверь закрыта для этого человека (хозяин просил не беспокоить).
   */
  function updateDoors(dt, people, locked) {
    const pulse = 0.35 + 0.25 * Math.sin(performance.now() / 380);
    for (const dd of cabDoors) {
      if (dd.glow && dd.glow.visible) dd.glow.material.opacity = pulse;
      const d = dd.c.door, dx = x + (dd.axis === 'x' ? dd.cx : d.x), dz = z + dd.cz;
      const want = people.some((p) => Math.hypot(p.x - dx, p.z - dz) < 2.2 && !(locked && locked(dd.i, p.uid, p))) ? 1 : 0;
      if (dd.open !== want) dd.open = want > dd.open ? Math.min(1, dd.open + dt * 2.6) : Math.max(0, dd.open - dt * 1.8);
      // створка уезжает к перегородке (к концу кабинета)
      if (dd.axis === 'x') dd.leaf.position.x = dd.base - dd.open * (dd.len - 0.1);
      else dd.leaf.position.z = dd.base + dd.slide * dd.open * (dd.len - 0.1);
      dd.r.off = dd.open > 0.7;
    }
  }

  // ---------- стена команды у лифта: фото и имена всех, кто в проекте ----------
  const tw = plan.teamWall, twW = tw.x2 - tw.x1, twCx = (tw.x1 + tw.x2) / 2;
  g.add(block(twW, 3.2, 0.25, mat(0xf8fafc), twCx, 0, tw.z));
  g.add(block(twW + 0.06, 0.14, 0.33, mat(T.accent), twCx, 3.09, tw.z, { cast: false }));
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
    const ST = screenTextures();
    const screenMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: ST.saver, emissive: 0xffffff, emissiveMap: ST.saver, emissiveIntensity: 0.55, roughness: 0.25 });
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
      screen: screenMat, busy: false, tag: null, group: set.group, top: set.top, fabric: set.fabric,
    };
  });

  /** Мягкий пуф: через него можно пройти, как через стулья */
  // круглый: сидя на нём, герой поворачивается стрелками
  const poufGeo = new THREE.CylinderGeometry(0.27, 0.25, 0.36, 28), poufTop = new THREE.SphereGeometry(0.27, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2);
  function pouf(color) {
    const p = new THREE.Group();
    const m = mat(color, { roughness: 1 });
    const body = new THREE.Mesh(poufGeo, m); body.position.y = 0.18; body.castShadow = true; p.add(body);
    const top = new THREE.Mesh(poufTop, m); top.scale.y = 0.25; top.position.y = 0.36; top.castShadow = true; p.add(top);
    const seam = new THREE.Mesh(new THREE.TorusGeometry(0.265, 0.012, 6, 28), mat(0xffffff, { roughness: 0.8, transparent: true, opacity: 0.35 }));
    seam.rotation.x = Math.PI / 2; seam.position.y = 0.36; p.add(seam);
    return p;
  }
  // ---------- сиденья: ставятся без столкновений, через них можно пройти ----------
  const chairGroup = new THREE.Group(); g.add(chairGroup);
  for (const c of plan.chairs) {
    let o = null;
    if (c.kind === 'office') o = officeChair(0x334155);
    else if (c.kind === 'armchair' && c.zone === 'hall') o = F.armchair(0x1d4ed8);
    else if (c.kind === 'armchair' && c.zone === 'screen') o = F.armchair(0x64748b);
    else if (c.kind === 'armchair' && c.zone === 'cabinet') o = F.armchair(c.part === 'desk' ? 0x4a2c1d : 0x1f2937); // кожа: у стола — коньячная
    else if (c.kind === 'chair') o = F.chair();
    else if (c.kind === 'pouf') o = pouf(c.side ? 0xf59e0b : 0x14b8a6);
    if (!o) continue; // диваны и кресла чилл-зоны ставятся целиком ниже
    o.position.set(c.x, 0, c.z); o.rotation.y = c.rot; chairGroup.add(o);
  }

  // ---------- экраны переговорной и зала: заставка или показ (экран и камера коллеги, этап 15) ----------
  const showScr = {};
  function showScreen(room, w, h) {
    const c = document.createElement('canvas'); c.width = 1280; c.height = Math.round(1280 * h / w);
    const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; textures.push(t);
    const idle = new THREE.MeshBasicMaterial({ map: t });
    const m = new THREE.Mesh(new THREE.PlaneGeometry(w, h), idle);
    m.userData.hit = { kind: 'show', room };
    showScr[room] = { m, c, t, idle, w, h, vt: null, vm: null };
    paintShowIdle(room, '', '');
    return m;
  }
  /** Заставка экрана: название комнаты и подсказка или «Показывает Аня» */
  function paintShowIdle(room, who, sub) {
    const S2 = showScr[room]; if (!S2) return;
    const trr = (v) => (v && window.BlockoI18n ? window.BlockoI18n.t(v) : v);
    const ctx = S2.c.getContext('2d'), W2 = S2.c.width, H2 = S2.c.height;
    const gr = ctx.createLinearGradient(0, 0, W2, H2); gr.addColorStop(0, room === 'hall' ? '#0f172a' : '#1e3a8a'); gr.addColorStop(1, room === 'hall' ? '#1e293b' : '#1e40af');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, W2, H2);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = room === 'hall' ? '#93c5fd' : '#ffffff';
    ctx.font = `700 ${Math.round(H2 * 0.16)}px Inter, system-ui, sans-serif`;
    ctx.fillText(who || trr(room === 'hall' ? 'Зал презентаций' : 'Переговорная'), W2 / 2, H2 * 0.44);
    ctx.fillStyle = 'rgba(255,255,255,0.65)'; ctx.font = `500 ${Math.round(H2 * 0.065)}px Inter, system-ui, sans-serif`;
    const hint = sub || (room === 'hall' ? '' : trr('Покажите свой экран или камеру: кнопка внизу')); // в зале без подсказки: кто показывает — знает, что со сцены
    if (hint) ctx.fillText(hint, W2 / 2, H2 * 0.62);
    S2.t.needsUpdate = true;
  }
  /** Показ на экране комнаты: video — элемент <video> с дорожкой (или null — заставка) */
  function setShow(room, video, who, sub) {
    const S2 = showScr[room]; if (!S2) return;
    if (S2.vt) { S2.vt.dispose(); S2.vm.dispose(); S2.vt = null; S2.vm = null; }
    S2.m.scale.set(1, 1, 1);
    if (!video) { S2.m.material = S2.idle; paintShowIdle(room, who, sub); return; }
    // сцена разговора: холст с пропорциями экрана (презентация, кто говорит, камеры) — обновляется снаружи
    if (video.tagName === 'CANVAS') {
      const ct = new THREE.CanvasTexture(video); ct.colorSpace = THREE.SRGBColorSpace;
      S2.vt = ct; S2.vm = new THREE.MeshBasicMaterial({ map: ct, color: 0xffffff });
      S2.m.material = S2.vm;
      return;
    }
    const vt = new THREE.VideoTexture(video); vt.colorSpace = THREE.SRGBColorSpace;
    S2.vt = vt; S2.vm = new THREE.MeshBasicMaterial({ map: vt, color: 0xffffff });
    S2.m.material = S2.vm;
    // картинка целиком, без растяжения: подгоняем размер под пропорции видео
    const fit = () => {
      if (!video.videoWidth || S2.vt !== vt) return;
      const a = video.videoWidth / video.videoHeight, b = S2.w / S2.h;
      S2.m.scale.set(a < b ? a / b : 1, a < b ? 1 : b / a, 1);
    };
    video.addEventListener('loadedmetadata', fit); video.addEventListener('resize', fit); fit();
  }

  // переговорная: длинный стол, экран на стене команды, растения
  const mt = plan.meetingTable;
  put([[mt.oval ? F.ovalTable(mt.w, mt.d) : F.table(mt.w, mt.d), mt.x, mt.z], [F.plant(1.6), plan.meeting.x1 + 0.6, plan.meeting.z2 - 0.6], [F.plant(1.4), plan.meeting.x1 + 0.6, plan.meeting.z1 + 0.7]]);
  // экран висит на стене у самой границы комнаты: зона указана явно, иначе его спрячут вместе с общим залом
  const mtFrame = box(3.4, 1.95, 0.08, mat(0x18181b), mt.x, 1.9, tw.z + 0.17);
  mtFrame.userData.zone = 'meeting'; g.add(mtFrame);
  const mtv = showScreen('meeting', 3.2, 1.8);
  mtv.userData.zone = 'meeting';
  mtv.position.set(mt.x, 1.9, tw.z + 0.22); g.add(mtv);

  // зал презентаций: большой экран у окон, сцена, трибуна, растения
  const hs = plan.hallScreen;
  floorPatch({ x1: hs.x - 4.2, z1: hs.z - 2.6, x2: hs.x + 4.2, z2: hs.z + 0.2 }, mat(0x1e293b, { roughness: 1 }), 0.03);
  g.add(box(hs.w + 0.24, 3.4, 0.12, mat(0x18181b), hs.x, 2.4, hs.z));
  const hsv = showScreen('hall', hs.w, 3.16);
  hsv.rotation.y = Math.PI; hsv.position.set(hs.x, 2.4, hs.z - 0.07); g.add(hsv);
  for (const sx of [-1, 1]) g.add(block(0.12, 0.7, 0.12, mat(0x18181b), hs.x + sx * (hs.w / 2 - 0.5), 0, hs.z));
  wall(hs.x, hs.z, hs.w + 0.3, 0.3);
  put([[F.workDesk(0.9), hs.x + hs.w / 2 + 0.8, hs.z - 1.8, Math.PI], [F.plant(1.8), plan.hall.x1 + 0.6, hs.z - 0.2], [F.plant(1.8), plan.hall.x2 - 0.6, hs.z - 0.2], [F.plant(1.5), plan.hall.x1 + 0.6, plan.hall.z1 + 0.7]]);

  // кабинет руководителя: диван и столик для разговора, книжный шкаф, растения
  // кабинет руководителя: свой стиль — орех, тёмная кожа, ковёр под столом и в уголке для приёма
  const cb = plan.cabinet, cs = plan.cabSofa, BR = plan.bossRoom, bdk = plan.desks[0];
  const bossSide = F.sideTable();
  put([
    [F.rug(3.4, 4.6, 0x334155), bdk.dx + 0.7, bdk.dz, 0, false],
    [F.rug(3.6, 3.6, 0x94a3b8), cs.x, cs.z + 1.5, 0, false], [cs.corner ? F.cornerSofa(0x1f2937, cs.len, cs.corner) : F.sofa(0x1f2937, cs.len), cs.x, cs.z, cs.rot, false], [F.coffeeTable(cs.table ? cs.table.w : 1.2, 0.6), cs.table ? cs.table.x : cs.x, cs.z + 1.35],
    [bossSide, BR.sideTable.x, BR.sideTable.z],
    ...BR.shelves.map((sh) => [F.bookshelf(sh.w), sh.x, sh.z, -Math.PI / 2]),
    // растение: угол у окон занят диваном — ставим вдоль восточного окна сразу за ним
    [F.plant(1.8), cb.x2 - 0.5, cs.corner ? cs.z - 0.45 + cs.corner + 0.55 : cb.z1 + 0.6], [F.plant(1.6), cb.x1 + 0.55, cb.z1 + 0.6], [F.floorLamp(), cb.x1 + 0.5, bdk.box.z1 - 0.9],
  ]);
  // книга на столике у дивана: нажали — открывается ссылка, которую выбрал руководитель
  const bookHit = bossSide.userData.book || null;
  if (bookHit) bookHit.userData.hit = { kind: 'book', cab: 0 };
  // кабинеты сотрудников: растение и торшер в углу у окна
  for (const c of plan.cabins) if (!c.boss) {
    const front = c.wallX + c.dir * (c.rect.x2 - c.rect.x1);
    // растение — в углу у окна или перегородки, подальше от двери (она у северного края)
    put([[F.plant(1.5), front - c.dir * 0.5, c.rect.z2 - 0.55], [F.floorLamp(), c.wallX + c.dir * 0.5, c.rect.z1 + 0.5]]);
  }

  // ---------- вещи на стене каждого кабинета (этап 8) ----------
  // Доска «Мои задачи», часы, календарь, листочки, картина. Данные — из окон верхней панели (office-app.js):
  // у своего кабинета — свои задачи, заметки и учёт дня; у чужих — те же вещи без личного текста.
  const CabK = window.BlockoCabinet;
  const canvasTex = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 4; textures.push(t); return { c, t, ctx: c.getContext('2d') }; };
  const FONT = 'Inter, system-ui, sans-serif';
  function wrapLines(ctx, text, max, rows) {
    const words = String(text || '').split(/\s+/);
    const out = [];
    let line = '';
    for (const w of words) {
      const next = line ? `${line} ${w}` : w;
      if (ctx.measureText(next).width <= max) { line = next; continue; }
      if (line) out.push(line);
      line = w;
      if (out.length === rows) break;
    }
    if (out.length < rows && line) out.push(line);
    if (out.length > rows) out.length = rows;
    if (out.length === rows && words.join(' ').length > out.join(' ').length) out[rows - 1] = cut(ctx, `${out[rows - 1]}…`, max);
    return out.map((l) => cut(ctx, l, max));
  }
  function paintBoard(k, face) {
    const { ctx, c, t } = k;
    const Wc = c.width, Hc = c.height;
    ctx.clearRect(0, 0, Wc, Hc);
    ctx.fillStyle = '#334155'; ctx.beginPath(); ctx.roundRect(0, 0, Wc, Hc, 18); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(10, 10, Wc - 20, Hc - 20, 12); ctx.fill();
    ctx.fillStyle = '#0f172a'; ctx.font = `700 34px ${FONT}`; ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
    ctx.fillText('Мои задачи', 32, 46);
    if (!face) {
      for (let i = 0; i < 4; i++) { ctx.fillStyle = '#eff6ff'; ctx.beginPath(); ctx.roundRect(28, 84 + i * 66, Wc - 56, 52, 10); ctx.fill(); }
      t.needsUpdate = true; return;
    }
    if (face.urgent) { const tx = `${face.urgent} срочно`; ctx.font = `600 24px ${FONT}`; const w = ctx.measureText(tx).width + 28; ctx.fillStyle = '#fee2e2'; ctx.beginPath(); ctx.roundRect(Wc - 32 - w, 28, w, 38, 19); ctx.fill(); ctx.fillStyle = '#b91c1c'; ctx.fillText(tx, Wc - 18 - w, 47); }
    if (!face.items.length) { ctx.fillStyle = '#64748b'; ctx.font = `500 26px ${FONT}`; ctx.fillText('Задач на вас пока нет', 32, 130); }
    face.items.forEach((it, i) => {
      const yy = 84 + i * 56;
      ctx.fillStyle = it.mark === 'Просрочено' ? '#fef2f2' : it.mark ? '#fffbeb' : '#eff6ff';
      ctx.beginPath(); ctx.roundRect(28, yy, Wc - 56, 48, 10); ctx.fill();
      let right = Wc - 44;
      if (it.mark) { ctx.font = `600 20px ${FONT}`; ctx.fillStyle = it.mark === 'Просрочено' ? '#b91c1c' : '#b45309'; ctx.textAlign = 'right'; ctx.fillText(it.mark, right, yy + 24); right -= ctx.measureText(it.mark).width + 16; ctx.textAlign = 'left'; }
      ctx.fillStyle = '#1e293b'; ctx.font = `500 24px ${FONT}`; ctx.fillText(cut(ctx, it.title, right - 44), 44, yy + 24);
    });
    if (face.more) { ctx.fillStyle = '#64748b'; ctx.font = `500 21px ${FONT}`; ctx.fillText(`и ещё ${face.more}`, 32, Hc - 28); }
    t.needsUpdate = true;
  }
  function paintStickers(k, st) {
    const { ctx, c, t } = k;
    ctx.clearRect(0, 0, c.width, c.height);
    const cols = ['#fde68a', '#fef08a', '#fed7aa', '#bbf7d0'];
    const items = st ? st.items : [];
    for (let i = 0; i < 4; i++) {
      const cx = 16 + (i % 2) * 200, cy = 14 + Math.floor(i / 2) * 176;
      const has = !st || i < items.length || (i === 0 && !items.length);
      if (!has) continue;
      ctx.save(); ctx.translate(cx + 90, cy + 80); ctx.rotate(((i * 37) % 7 - 3) * 0.012);
      ctx.fillStyle = 'rgba(0,0,0,0.12)'; ctx.fillRect(-84, -74, 172, 156);
      ctx.fillStyle = cols[i]; ctx.fillRect(-88, -78, 172, 156);
      ctx.fillStyle = 'rgba(0,0,0,0.06)'; ctx.fillRect(-88, -78, 172, 16);
      const text = st ? (items[i] || (i === 0 ? 'Заметок пока нет. Нажмите, чтобы написать.' : '')) : '';
      if (text) {
        ctx.fillStyle = '#3f3f46'; ctx.font = `500 21px ${FONT}`; ctx.textBaseline = 'top'; ctx.textAlign = 'left';
        wrapLines(ctx, text, 150, 4).forEach((l, r) => ctx.fillText(l, -76, -52 + r * 28));
      }
      ctx.restore();
    }
    if (st && st.more) { ctx.fillStyle = '#52525b'; ctx.font = `600 20px ${FONT}`; ctx.textBaseline = 'alphabetic'; ctx.textAlign = 'right'; ctx.fillText(`+${st.more}`, c.width - 10, c.height - 4); }
    t.needsUpdate = true;
  }
  function paintClock(k, face) {
    const { ctx, c, t } = k;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.roundRect(0, 0, c.width, c.height, 26); ctx.fill();
    ctx.fillStyle = '#f8fafc'; ctx.font = `700 92px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(face.time, c.width / 2, face.line ? 78 : c.height / 2);
    if (face.line) {
      if (face.on) { ctx.fillStyle = '#22c55e'; ctx.beginPath(); ctx.arc(34, 168, 9, 0, Math.PI * 2); ctx.fill(); }
      ctx.fillStyle = '#cbd5e1'; ctx.font = `500 26px ${FONT}`; ctx.fillText(cut(ctx, face.line, c.width - 70), c.width / 2 + (face.on ? 10 : 0), 168);
    }
    t.needsUpdate = true;
  }
  // Настенные часы: до трёх циферблатов в ряд, под каждым город и разница с местным временем
  function paintWorld(k, faces) {
    const { ctx, c, t } = k;
    const Wc = c.width, Hc = c.height;
    ctx.clearRect(0, 0, Wc, Hc);
    const slot = 200;
    const x0 = (Wc - slot * faces.length) / 2;
    faces.forEach((f, n) => {
      const cx = x0 + slot * n + slot / 2, cy = 88, R = 76;
      if (f.style === 'digital') {
        ctx.fillStyle = '#0b1220'; ctx.beginPath(); ctx.roundRect(cx - 88, cy - 46, 176, 92, 18); ctx.fill();
        ctx.strokeStyle = '#334155'; ctx.lineWidth = 4; ctx.stroke();
        ctx.fillStyle = '#34d399'; ctx.font = `700 52px ui-monospace, Menlo, Consolas, monospace`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(f.time, cx, cy + 3);
      } else {
        const dark = f.style === 'dark';
        ctx.fillStyle = 'rgba(0,0,0,0.18)'; ctx.beginPath(); ctx.arc(cx + 3, cy + 4, R, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = dark ? '#111827' : '#ffffff'; ctx.beginPath(); ctx.arc(cx, cy, R, 0, Math.PI * 2); ctx.fill();
        ctx.strokeStyle = dark ? '#9ca3af' : '#1f2937'; ctx.lineWidth = 7; ctx.stroke();
        for (let q = 0; q < 12; q++) {
          const a = q * Math.PI / 6, big = q % 3 === 0;
          ctx.strokeStyle = dark ? '#e5e7eb' : '#334155'; ctx.lineWidth = big ? 5 : 2.5;
          ctx.beginPath(); ctx.moveTo(cx + Math.sin(a) * (R - (big ? 20 : 14)), cy - Math.cos(a) * (R - (big ? 20 : 14)));
          ctx.lineTo(cx + Math.sin(a) * (R - 7), cy - Math.cos(a) * (R - 7)); ctx.stroke();
        }
        const hand = (ang, len, w, col) => { ctx.strokeStyle = col; ctx.lineWidth = w; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(cx, cy); ctx.lineTo(cx + Math.sin(ang) * len, cy - Math.cos(ang) * len); ctx.stroke(); };
        hand(((f.h % 12) + f.m / 60) * Math.PI / 6, R * 0.5, 7, dark ? '#f9fafb' : '#111827');
        hand(f.m * Math.PI / 30, R * 0.74, 4.5, dark ? '#38bdf8' : '#111827');
        ctx.fillStyle = dark ? '#38bdf8' : '#dc2626'; ctx.beginPath(); ctx.arc(cx, cy, 6, 0, Math.PI * 2); ctx.fill();
        ctx.lineCap = 'butt';
      }
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillStyle = '#0f172a'; ctx.font = `700 26px ${FONT}`;
      const lw = Math.min(slot - 12, ctx.measureText(f.city).width + 24);
      ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.beginPath(); ctx.roundRect(cx - lw / 2, 178, lw, 36, 10); ctx.fill();
      ctx.fillStyle = '#0f172a'; ctx.fillText(cut(ctx, f.city, slot - 30), cx, 197);
      if (f.diff) { ctx.fillStyle = '#475569'; ctx.font = `500 19px ${FONT}`; ctx.fillText(cut(ctx, f.diff, slot - 10), cx, 228); }
    });
    t.needsUpdate = true;
  }
  function paintCalendar(k, face) {
    const { ctx, c, t } = k;
    const Wc = c.width;
    ctx.clearRect(0, 0, Wc, c.height);
    ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(0, 0, Wc, c.height, 14); ctx.fill();
    ctx.fillStyle = '#dc2626'; ctx.beginPath(); ctx.roundRect(0, 0, Wc, 70, [14, 14, 0, 0]); ctx.fill();
    ctx.fillStyle = '#ffffff'; ctx.font = `700 30px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText(face.title, Wc / 2, 36);
    const cw = (Wc - 24) / 7;
    ctx.font = `600 18px ${FONT}`; ctx.fillStyle = '#64748b';
    face.head.forEach((h, i) => ctx.fillText(h, 12 + cw * i + cw / 2, 92));
    face.weeks.forEach((w, r) => w.forEach((d, i) => {
      if (!d) return;
      const cx = 12 + cw * i + cw / 2, cy = 130 + r * 44;
      if (d === face.today) { ctx.fillStyle = '#2563eb'; ctx.beginPath(); ctx.arc(cx, cy, 19, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#ffffff'; }
      else ctx.fillStyle = i >= 5 ? '#dc2626' : '#1e293b';
      ctx.font = `${d === face.today ? 700 : 500} 21px ${FONT}`;
      ctx.fillText(String(d), cx, cy + 1);
    }));
    t.needsUpdate = true;
  }
  const picCache = new Map();
  function paintPicture(k, id, img) {
    const { ctx, c, t } = k;
    const Wc = c.width, Hc = c.height;
    if (img) {
      const s = Math.max(Wc / img.width, Hc / img.height);
      ctx.drawImage(img, (Wc - img.width * s) / 2, (Hc - img.height * s) / 2, img.width * s, img.height * s);
      t.needsUpdate = true; return;
    }
    const p = (CabK && CabK.PICTURES.find((x) => x.id === id)) || { colors: [0x7dd3fc, 0x0369a1, 0xfde68a] };
    const [a, b, sun] = p.colors.map(hex);
    const sky = ctx.createLinearGradient(0, 0, 0, Hc); sky.addColorStop(0, a); sky.addColorStop(1, '#ffffff');
    ctx.fillStyle = sky; ctx.fillRect(0, 0, Wc, Hc);
    ctx.fillStyle = sun; ctx.beginPath(); ctx.arc(Wc * 0.74, Hc * 0.3, Hc * 0.12, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = b;
    if (id === 'mountains') { ctx.beginPath(); ctx.moveTo(0, Hc); ctx.lineTo(Wc * 0.3, Hc * 0.35); ctx.lineTo(Wc * 0.52, Hc * 0.7); ctx.lineTo(Wc * 0.75, Hc * 0.42); ctx.lineTo(Wc, Hc); ctx.fill(); }
    else if (id === 'forest') { for (let i = 0; i < 9; i++) { const x0 = i * Wc / 8, h = Hc * (0.45 + (i % 3) * 0.1); ctx.beginPath(); ctx.moveTo(x0 - 34, Hc); ctx.lineTo(x0, Hc - h); ctx.lineTo(x0 + 34, Hc); ctx.fill(); } }
    else if (id === 'city') { for (let i = 0; i < 10; i++) { const h = Hc * (0.25 + ((i * 7) % 5) * 0.1); ctx.fillRect(i * Wc / 10 + 3, Hc - h, Wc / 10 - 6, h); } ctx.fillStyle = sun; for (let i = 0; i < 24; i++) ctx.fillRect(((i * 53) % Wc), Hc - 20 - ((i * 29) % 90), 6, 8); }
    else if (id === 'abstract') { ctx.globalAlpha = 0.85; ctx.fillRect(Wc * 0.1, Hc * 0.2, Wc * 0.35, Hc * 0.6); ctx.fillStyle = sun; ctx.beginPath(); ctx.arc(Wc * 0.62, Hc * 0.6, Hc * 0.25, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = 1; }
    else if (id === 'own') { ctx.fillStyle = '#9ca3af'; ctx.font = `600 30px ${FONT}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle'; ctx.fillText('Своя картинка', Wc / 2, Hc / 2); }
    else { ctx.beginPath(); ctx.moveTo(0, Hc * 0.62); for (let x2 = 0; x2 <= Wc; x2 += 20) ctx.lineTo(x2, Hc * 0.62 + Math.sin(x2 / 40) * 8); ctx.lineTo(Wc, Hc); ctx.lineTo(0, Hc); ctx.fill(); }
    t.needsUpdate = true;
  }
  function presetTex(id) {
    if (!picCache.has(id)) { const k = canvasTex(480, 320); paintPicture(k, id); picCache.set(id, k.t); }
    return picCache.get(id);
  }
  // общие для чужих кабинетов: без личного текста; календарь и время у всех одинаковые
  const gen = { board: canvasTex(640, 380), stick: canvasTex(416, 360), clock: canvasTex(372, 204), cal: canvasTex(320, 400) };
  paintBoard(gen.board, null);
  paintStickers(gen.stick, null);
  const clockNow = () => (CabK ? CabK.clockFace(Date.now(), null) : { time: '', line: '' });
  paintClock(gen.clock, { time: clockNow().time, line: '' });
  if (CabK) paintCalendar(gen.cal, CabK.calendarFace(new Date()));
  const basic = (k) => new THREE.MeshBasicMaterial({ map: k.t || k, transparent: true });
  const genM = { board: basic(gen.board), stick: basic(gen.stick), clock: basic(gen.clock), cal: basic(gen.cal) };
  const wallHits = [];
  for (const k of Object.keys(showScr)) wallHits.push(showScr[k].m); // экраны переговорной и зала
  if (bookHit) wallHits.push(bookHit);
  const frameM = mat(0x3f3f46, { roughness: 0.6 });
  // У сотрудников вещи на сплошной стене перед столом; у руководителя — на южной стене у двери (слева от него),
  // потому что он сидит спиной к стене с логотипом. Картины у руководителя нет: вместо неё стенды с цифрами.
  const cabWall = plan.cabins.map((c) => {
    const ww = c.boss && plan.bossRoom ? plan.bossRoom.workWall : null;
    const off = 1.85;
    const wx = c.wallX + c.dir * 0.135;
    const item = (kind, w, h, m, along, yy) => {
      const o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m);
      if (ww) { o.rotation.y = Math.PI; o.position.set(along, yy, ww.z + 0.005); }
      else { o.rotation.y = c.dir * Math.PI / 2; o.position.set(wx, yy, along); }
      o.userData.hit = { kind, cab: c.i };
      // вещь знает свой кабинет: иначе у сплошной стены её относило к соседу за стеной (и она просвечивала силуэтом)
      o.userData.zone = `c${c.i}`;
      g.add(o); wallHits.push(o); return o;
    };
    // где что висит: вдоль стены (z у сотрудника, x у руководителя)
    const P = ww
      ? { pic: ww.x1 + 1.2, tasks: ww.x1 + 1.2, cal: ww.x1 + 2.65, stickY: 1.05 }
      : { pic: c.cz - off, tasks: c.cz, cal: c.cz + off, stickY: 1.25 };
    // картина в рамке
    if (!ww) { const fr = box(0.04, 0.9, 1.3, frameM, c.wallX + c.dir * 0.14, 2.17, P.pic, { cast: false }); fr.userData.zone = `c${c.i}`; g.add(fr); }
    const picMat = new THREE.MeshBasicMaterial({ map: presetTex('sea') });
    const pic = item('picture', 1.2, 0.8, picMat, P.pic, 2.17);
    if (ww) { pic.visible = false; wallHits.splice(wallHits.indexOf(pic), 1); } else pic.position.x = c.wallX + c.dir * 0.165;
    // настенные часы с городами: над календарём, рисуются по настройкам хозяина кабинета
    const world = ww ? item('worldclock', 1.2, 0.48, new THREE.MeshBasicMaterial({ transparent: true }), P.cal, 2.7)
      : item('worldclock', 1.5, 0.6, new THREE.MeshBasicMaterial({ transparent: true }), P.cal, 2.72);
    world.visible = false;
    return {
      i: c.i,
      world, worldK: null, worldKey: '',
      board: item('tasks', 1.6, 0.95, genM.board, P.tasks, 2.05),
      clock: item('clock', 0.62, 0.34, genM.clock, P.tasks, 2.78),
      cal: item('calendar', 0.8, 1.0, genM.cal, P.cal, 1.9),
      stick: item('stickers', 1.04, 0.9, genM.stick, P.pic, P.stickY),
      pic, picMat, picKey: '',
    };
  });
  // «Обустроить кабинет»: облицовка сплошной стены, плафон, мебель (один источник света — в своём кабинете)
  const plainWall = mat(0xffffff);
  const liners = plan.cabins.map((c) => {
    if (c.boss && plan.bossRoom) {
      // у руководителя облицовка — на стене с рабочими вещами и стендами
      const ww = plan.bossRoom.linerWall || plan.bossRoom.workWall, len = ww.x2 - ww.x1 - 0.06;
      const o = box(len, 3.15, 0.012, plainWall, (ww.x1 + ww.x2) / 2, 1.6, ww.z + 0.016, { cast: false });
      o.userData.zone = `c${c.i}`; g.add(o); return o;
    }
    const len = c.rect.z2 - c.rect.z1 - 0.06;
    const o = box(0.012, 3.15, len, plainWall, c.wallX + c.dir * 0.126, 1.6, (c.rect.z1 + c.rect.z2) / 2, { cast: false });
    o.userData.zone = `c${c.i}`; g.add(o); return o;
  });
  const lamps = plan.cabins.map((c) => {
    const m = new THREE.MeshStandardMaterial({ color: 0xffffff, emissive: 0xfff4e0, emissiveIntensity: 0.7, roughness: 0.4 });
    const cx = (c.rect.x1 + c.rect.x2) / 2;
    // плафон на потолке не ставим: сверху камера смотрит сквозь потолок, и он закрывал стену. Свет — от лампы кабинета
    return { m, cx };
  });
  const cabLight = new THREE.PointLight(0xfff4e0, 0, 7.5, 1.6);
  cabLight.visible = false; g.add(cabLight);
  const deskOfCab = (i) => desks.find((d) => d.cab === i);
  const looks = [];
  /** Вид кабинета i по настройкам (cabinet-logic normCabinet); img — своя картинка для картины */
  function setLook(i, look, img) {
    const c = plan.cabins[i];
    if (!c || !CabK) return;
    const v = CabK.normCabinet(look);
    const wc = (CabK.WALLS.find((q) => q.id === v.wall) || {}).color || 0xffffff;
    liners[i].material = v.mat === 'plain' ? mat(wc) : texMat(v.mat, v.mat === 'brick' ? 3 : 2, wc, { roughness: 0.9 });
    const L = CabK.lightOf(v);
    lamps[i].m.emissive.setHex(L.color); lamps[i].m.emissiveIntensity = 0.3 + L.intensity * 0.6;
    if (i === mineI) { cabLight.color.setHex(L.color); cabLight.intensity = L.intensity * 2.2; }
    const set = CabK.SETS.find((q) => q.id === v.set) || CabK.SETS[0];
    const d = deskOfCab(i);
    if (d) {
      d.top.material = texMat('wood', 1, set.desk, { roughness: 0.45 });
      for (const f of d.fabric) f.material = mat(set.chair);
    }
    setPicture(i, v.pic, v.pic === 'own' ? img : null, v.picSeed);
    looks[i] = v;
    drawWorld(i);
  }
  /** Настенные часы кабинета i: перерисовать, если сменилось время или настройка */
  function drawWorld(i, now = Date.now()) {
    const cw = cabWall[i];
    if (!cw || !CabK) return;
    const v = looks[i] || CabK.DEF;
    const faces = CabK.worldFace(now, v.clocks);
    cw.world.visible = faces.length > 0;
    if (!faces.length) return;
    const key = JSON.stringify(faces);
    if (key === cw.worldKey) return;
    cw.worldKey = key;
    if (!cw.worldK) { cw.worldK = canvasTex(600, 240); cw.world.material.map = cw.worldK.t; cw.world.material.needsUpdate = true; }
    paintWorld(cw.worldK, faces);
  }
  let mineK = null, mineI = -1;
  /** Чей кабинет мой: туда — свои задачи, заметки и учёт дня; остальным — общие картинки */
  function setMine(i) {
    if (i === mineI) return;
    const prev = cabWall[mineI];
    if (prev) { prev.board.material = genM.board; prev.stick.material = genM.stick; prev.clock.material = genM.clock; }
    mineI = i;
    const cw = cabWall[i];
    cabLight.visible = !!cw;
    if (!cw) return;
    cabLight.position.set(lamps[i].cx, 2.6, plan.cabins[i].cz);
    if (looks[i] && CabK) { const L = CabK.lightOf(looks[i]); cabLight.color.setHex(L.color); cabLight.intensity = L.intensity * 2.2; }
    else cabLight.intensity = 1.1;
    if (!mineK) {
      mineK = { board: canvasTex(640, 380), stick: canvasTex(416, 360), clock: canvasTex(372, 204) };
      mineK.m = { board: basic(mineK.board), stick: basic(mineK.stick), clock: basic(mineK.clock) };
      paintBoard(mineK.board, CabK ? CabK.tasksFace([]) : null);
      paintStickers(mineK.stick, CabK ? CabK.stickersOf('') : null);
      paintClock(mineK.clock, clockNow());
    }
    cw.board.material = mineK.m.board; cw.stick.material = mineK.m.stick; cw.clock.material = mineK.m.clock;
  }
  /** Перерисовать свой кабинет: { tasks, stickers, clock } — уже готовые «лица» из cabinet-logic */
  function drawMine(f) {
    if (!mineK) return;
    if (f.tasks) paintBoard(mineK.board, f.tasks);
    if (f.stickers) paintStickers(mineK.stick, f.stickers);
    if (f.clock) paintClock(mineK.clock, f.clock);
  }
  let calDay = new Date().getDate();
  /** Раз в минуту: общие часы и календарь (сменился день) */
  function tickWall(now = Date.now()) {
    if (!CabK) return;
    paintClock(gen.clock, { time: CabK.clockFace(now, null).time, line: '' });
    for (const cw of cabWall) drawWorld(cw.i, now);
    const d = new Date(now);
    if (d.getDate() !== calDay) { calDay = d.getDate(); paintCalendar(gen.cal, CabK.calendarFace(d)); }
  }
  /** Картина кабинета i: заготовка по id или своя картинка (Image) */
  // случайные фото на картинах: по seed одно и то же у всех; грузятся один раз, пока грузится — «Море»
  const photoCache = new Map(); // seed → { k, ready, wait: [i] }
  const roomSeed = String(seed || name || 'blocko').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40) || 'blocko';
  function photoTex(sd, i) {
    let ph = photoCache.get(sd);
    if (!ph) {
      ph = { k: canvasTex(480, 320), ready: false, wait: new Set() };
      photoCache.set(sd, ph);
      const im = new Image(); im.crossOrigin = 'anonymous';
      im.onload = () => {
        paintPicture(ph.k, 'own', im); ph.ready = true;
        for (const j of ph.wait) { const cw = cabWall[j]; if (cw && cw.picKey === `photo:${sd}`) { cw.picMat.map = ph.k.t; cw.picMat.needsUpdate = true; } }
        ph.wait.clear();
      };
      im.src = CabK && CabK.photoUrl ? CabK.photoUrl(sd) : `https://picsum.photos/seed/${sd}/480/320`;
    }
    if (ph.ready) return ph.k.t;
    ph.wait.add(i);
    return presetTex('sea');
  }
  /** Картина кабинета i: пресет, своя картинка (img) или случайное фото (seed — своё; нет — у каждого кабинета своё) */
  function setPicture(i, id, img, picSeed) {
    const cw = cabWall[i];
    if (!cw) return;
    const sd = id === 'photo' ? (picSeed || `${roomSeed}-${i}`) : '';
    const key = img ? `img:${img.src.length}:${img.src.slice(-24)}` : id === 'photo' ? `photo:${sd}` : id;
    if (cw.picKey === key) return;
    cw.picKey = key;
    if (cw.own) { cw.own.t.dispose(); cw.own = null; }
    if (img) { cw.own = canvasTex(480, 320); paintPicture(cw.own, 'own', img); cw.picMat.map = cw.own.t; }
    else if (id === 'photo') cw.picMat.map = photoTex(sd, i);
    else cw.picMat.map = presetTex(id);
    cw.picMat.needsUpdate = true;
  }

  for (const cw of cabWall) drawWorld(cw.i);

  // чилл-зона: релакс-экран, лаунж-уголки с диванами «компанией», игровые столики у окон
  const ch = plan.chill;
  const lounge = [];
  // лаунж-уголки: ковёр, столик из ореха, диваны друг напротив друга, кресла с торцов, торшер и растение
  const podColors = [0x2563eb, 0x0f766e, 0x7c3aed];
  (plan.lounges || []).forEach((lg, k) => {
    lounge.push([F.rug(4.4, 5.4, [0xcbd5e1, 0xd6d3d1, 0xe2e8f0][k % 3]), lg.x, lg.z, 0, false], [F.loungeTable(lg.w, lg.d), lg.x, lg.z]);
    lounge.push([F.floorLamp(), lg.x - 1.9, lg.z + 1.55], [F.plant(1.4), lg.x + 1.95, lg.z - 1.55]);
  });
  plan.sofas.forEach((sf, k) => lounge.push([F.sofa(podColors[Math.floor(k / 2) % 3], sf.len), sf.x, sf.z, sf.rot, false]));
  for (const a of plan.armchairs) lounge.push([F.armchair(0xf59e0b), a.x, a.z, a.rot, false]);
  const kz = plan.kitchen.z;
  const kx = plan.kitchen.x1;
  // вместо кухни — релакс-экран на стенке, под ним низкая тумба, по бокам растения
  lounge.push([F.plant(1.8), ch.x1 + 0.4, ch.z2 - 0.4], [F.plant(1.6), ch.x2 - 0.4, ch.z2 - 0.4], [F.plant(1.6), kx + 0.4, kz], [F.plant(1.6), kx + 5.4, kz]);
  put(lounge);
  // кофе-точка между стенами с кабинетами (когда стен две): стойка у окна и два стула
  if (plan.coffee) { const cf = plan.coffee; put([[F.kitchen(cf.w), cf.x, cf.z, Math.PI]]); }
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
  // вывеска над кухней: видна от экрана и от лифта
  // за кухней — невысокая стенка: отделяет чилл-зону от зоны у экрана, на ней вывеска с двух сторон
  const kw = 6.6, kcx = kx + 2.9, kwz = kz - 0.42;
  if (!plan.kitchen.onWall) {
    g.add(block(kw, 2.6, 0.14, mat(0xe7e5e4), kcx, 0, kwz));
    g.add(block(kw + 0.02, 0.1, 0.16, mat(T.accent), kcx, 2.6, kwz));
    wall(kcx, kwz, kw, 0.3, true);
    const chillSign = textPlane('Чилл-зона', 4.2, 0.5, { bg: hex(T.accent), color: '#ffffff', px: 60 });
    chillSign.rotation.y = Math.PI; chillSign.position.set(kcx, 2.1, kwz - 0.08); g.add(chillSign);
  }
  // вывеска — по центру чилл-зоны, высоко на панорамном стекле (над экраном казалось, что «Чилл-зона» — это камин).
  // Тёмная, как стена директора: глубокий синий, тонкая латунная рамка, светлые буквы
  const chillSign2 = (() => {
    const w = 5.0, h = 0.72, c = document.createElement('canvas'); c.width = 1600; c.height = Math.round(1600 * h / w);
    const ctx = c.getContext('2d'), W2 = c.width, H2 = c.height, R = H2 * 0.22;
    const bgG = ctx.createLinearGradient(0, 0, 0, H2); bgG.addColorStop(0, '#1e293b'); bgG.addColorStop(1, '#0b1120');
    ctx.fillStyle = bgG; ctx.beginPath(); ctx.roundRect(4, 4, W2 - 8, H2 - 8, R); ctx.fill();
    ctx.lineWidth = 5; ctx.strokeStyle = '#d4b06a'; ctx.beginPath(); ctx.roundRect(14, 14, W2 - 28, H2 - 28, R - 10); ctx.stroke();
    const label = window.BlockoI18n ? window.BlockoI18n.t('Чилл-зона') : 'Чилл-зона';
    ctx.font = `700 ${Math.round(H2 * 0.46)}px Inter, system-ui, sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    const tw = Math.min(ctx.measureText(label).width, W2 * 0.7);
    // латунные чёрточки по бокам от слова
    ctx.fillStyle = '#d4b06a';
    for (const sx of [-1, 1]) ctx.fillRect(W2 / 2 + sx * (tw / 2 + 50) - (sx < 0 ? 110 : 0), H2 / 2 - 3, 110, 6);
    ctx.fillStyle = '#f5e6c4'; ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 10;
    ctx.fillText(label, W2 / 2, H2 / 2 + 4, W2 * 0.7);
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 8; textures.push(tex);
    return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
  })();
  chillSign2.rotation.y = -Math.PI / 2; chillSign2.renderOrder = 4; // лицом в комнату, от окна; поверх стекла
  chillSign2.position.set(W / 2 - 0.12, Math.min(3.75, Office.TOWER.FH - Office.TOWER.SLAB - 0.8), (ch.z1 + ch.z2) / 2); g.add(chillSign2);

  // ---------- релакс-экран в чилл-зоне: видео YouTube по кругу без звука (этап доработки 4) ----------
  const rx = plan.relax;
  const rxCanvas = document.createElement('canvas'); rxCanvas.width = 1280; rxCanvas.height = 720;
  const rxTex = new THREE.CanvasTexture(rxCanvas); rxTex.colorSpace = THREE.SRGBColorSpace; rxTex.anisotropy = 4;
  textures.push(rxTex);
  const rxMat = new THREE.MeshBasicMaterial({ map: rxTex });
  {
    const ctx = rxCanvas.getContext('2d');
    const trr = (v) => (v && window.BlockoI18n ? window.BlockoI18n.t(v) : v);
    const gr = ctx.createLinearGradient(0, 0, 1280, 720); gr.addColorStop(0, '#0f766e'); gr.addColorStop(1, '#1e1b4b');
    ctx.fillStyle = gr; ctx.fillRect(0, 0, 1280, 720);
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillStyle = 'rgba(255,255,255,0.92)'; ctx.font = '700 60px Inter, system-ui, sans-serif'; ctx.fillText(trr('Релакс-видео'), 640, 330);
    ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.font = '500 32px Inter, system-ui, sans-serif'; ctx.fillText(trr('Играет, пока вы в чилл-зоне'), 640, 400);
    rxTex.needsUpdate = true;
  }
  const rxDark = mat(0x0a0a0a, { roughness: 0.3, metalness: 0.4 });
  g.add(box(rx.w + 0.08, rx.h + 0.08, 0.05, rxDark, rx.x, rx.y, rx.z + 0.02));
  const rxScreen = new THREE.Mesh(new THREE.PlaneGeometry(rx.w, rx.h), rxMat);
  rxScreen.position.set(rx.x, rx.y, rx.z + 0.05);
  g.add(rxScreen); // картинку и нажатия даёт slideScreen ниже (слайды: видео и партии)
  // низкая тумба под экраном
  const rxOak = texMat('wood', 1, 0x5b3a26, { roughness: 0.45 });
  g.add(block(3.0, 0.42, 0.38, rxOak, rx.x, 0, rx.z + 0.22));
  g.add(block(3.02, 0.03, 0.4, mat(0x27272a), rx.x, 0.42, rx.z + 0.22));
  wall(rx.x, rx.z + 0.22, 3.0, 0.38);

  // растения: по углам зоны перед экраном и вдоль окон над входом (проход вдоль окон свободен)
  const wk = plan.work;
  put([[F.plant(1.6), wk.x1 + 0.3, wk.z2 - 0.4], [F.plant(1.6), wk.x2 - 0.4, wk.z2 - 0.4]]);

  scene.add(g);

  const chairs = plan.chairs.map((c, i) => ({ i, x: x + c.x, z: z + c.z, y, rot: c.rot, zone: c.zone, kind: c.kind, game: c.game, side: c.side, cab: c.cab }));

  function drawBoard(columns, cards) { paintTasks(canvas, tex, columns, cards); }
  /** Доска вкладки на холсте cv (большой экран или плазма): колонки и задачи, сколько влезет по высоте */
  function paintTasks(cv, tx, columns, cards) {
    const ctx = cv.getContext('2d');
    const Wc = cv.width, Hc = cv.height;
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
      const show = list.slice(0, Math.max(1, Math.floor((Hc - gap * 2 - 52 - 30) / 56)));
      show.forEach((c, k) => {
        const yy = gap + 52 + k * 56;
        ctx.fillStyle = '#eff6ff'; ctx.beginPath(); ctx.roundRect(cx + 8, yy, cw - 16, 48, 10); ctx.fill();
        ctx.fillStyle = '#27272a'; ctx.font = '500 20px Inter, system-ui, sans-serif';
        ctx.fillText(cut(ctx, c.title || 'Без названия', cw - 36), cx + 18, yy + 24);
      });
      if (list.length > show.length) { ctx.fillStyle = '#71717a'; ctx.font = '500 19px Inter, system-ui, sans-serif'; ctx.fillText(`и ещё ${list.length - show.length}`, cx + 14, gap + 52 + show.length * 56 + 16); }
    });
    if (columns.length > cols.length) { ctx.fillStyle = '#71717a'; ctx.font = '500 19px Inter, system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.fillText(`ещё колонок: ${columns.length - cols.length}`, Wc - 18, Hc - 8); }
    tx.needsUpdate = true;
  }
  // ---------- большой экран у входа: слайды (см. slideScreen ниже) ----------
  // Видео играет в iframe за холстом: на месте экрана WebGL оставляет прозрачное «окно».
  const holeMat = new THREE.MeshBasicMaterial({ color: 0x000000, opacity: 0, blending: THREE.NoBlending });

  // ---------- кабинет руководителя: логотип за спиной ----------
  const BR2 = plan.bossRoom;
  const bossCanvas = (w, h) => { const c = document.createElement('canvas'); c.width = w; c.height = h; const t = new THREE.CanvasTexture(c); t.colorSpace = THREE.SRGBColorSpace; t.anisotropy = 8; textures.push(t); return { c, t, ctx: c.getContext('2d') }; };
  const BF = 'Inter, system-ui, sans-serif';
  const tr = (v) => (v && window.BlockoI18n ? window.BlockoI18n.t(v) : v);
  // стена за спиной: ореховые панели с подсветкой и большой логотип
  const lw = BR2.logoWall;
  const cab0 = plan.cabins[0];
  const panelEnd = cab0.door.axis === 'x' ? cab0.rect.z2 : cab0.door.z1; // дверь в этой стене — панели до неё
  const panelLen = panelEnd - cab0.rect.z1 - 0.1;
  g.add(box(0.03, 3.0, panelLen, walnut, lw.x + 0.005, 1.5, (cab0.rect.z1 + panelEnd) / 2, { cast: false }));
  for (let k = 1; k < 8; k++) g.add(box(0.012, 3.0, 0.03, mat(0x3f2718), lw.x + 0.025, 1.5, cab0.rect.z1 + (panelLen * k) / 8, { cast: false }));
  const glowStrip = box(0.02, 0.03, lw.w + 0.6, new THREE.MeshBasicMaterial({ color: 0xffe2b0 }), lw.x + 0.03, lw.y + lw.h / 2 + 0.25, lw.z, { cast: false });
  g.add(glowStrip);
  const logoK = bossCanvas(1600, 760);
  const logoMesh = new THREE.Mesh(new THREE.PlaneGeometry(lw.w, lw.w * 760 / 1600), new THREE.MeshBasicMaterial({ map: logoK.t, transparent: true }));
  logoMesh.rotation.y = Math.PI / 2; logoMesh.position.set(lw.x + 0.04, lw.y, lw.z);
  logoMesh.userData.hit = { kind: 'logo', cab: 0 };
  g.add(logoMesh); wallHits.push(logoMesh);
  let logoKey = '', logoImg = null, logoWant = '', logoFaceNow = null;
  /** face: { name, mark, img } из BlockoBossWall.logoFace. Своя картинка грузится один раз, до загрузки — знак */
  function drawLogo(face) {
    logoFaceNow = face;
    const ready = !!(face.img && logoImg && logoImg.dataset.src === face.img);
    const key = JSON.stringify(face) + ready;
    if (key === logoKey) return;
    logoKey = key;
    const { ctx, c } = logoK;
    ctx.clearRect(0, 0, c.width, c.height);
    const S = 420, mx = c.width / 2 - S / 2, my = 40;
    if (face.img && !ready && logoWant !== face.img) {
      logoWant = face.img;
      const im = new Image(); im.crossOrigin = 'anonymous'; im.dataset.src = face.img;
      im.onload = () => { if (logoWant !== im.dataset.src) return; logoImg = im; if (logoFaceNow) drawLogo(logoFaceNow); };
      im.src = face.img;
    }
    if (ready) {
      // логотип — в том же знаке вместо букв: латунная рамка, тонкая белая окантовка, картинка со скруглёнными углами
      ctx.fillStyle = '#d4b06a'; ctx.beginPath(); ctx.roundRect(mx - 10, my - 10, S + 20, S + 20, 96); ctx.fill();
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(mx, my, S, S, 88); ctx.fill();
      const B = 7; // толщина белой окантовки
      ctx.save(); ctx.beginPath(); ctx.roundRect(mx + B, my + B, S - 2 * B, S - 2 * B, 88 - B); ctx.clip();
      const iw = logoImg.naturalWidth || logoImg.width || S, ih = logoImg.naturalHeight || logoImg.height || S; // у SVG размера может не быть
      // почти квадратная картинка заполняет знак целиком; вытянутая — помещается целиком на белом
      const box = S - 2 * B, ar = iw / ih;
      const k = ar > 0.8 && ar < 1.25 ? Math.max(box / iw, box / ih) : Math.min(box * 0.9 / iw, box * 0.9 / ih);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(logoImg, c.width / 2 - iw * k / 2, my + S / 2 - ih * k / 2, iw * k, ih * k);
      ctx.restore();
    } else {
      // знак: латунная рамка, тёмно-синий квадрат, буквы проекта
      const gr = ctx.createLinearGradient(mx, my, mx + S, my + S); gr.addColorStop(0, '#1e3a8a'); gr.addColorStop(1, '#0f172a');
      ctx.fillStyle = '#d4b06a'; ctx.beginPath(); ctx.roundRect(mx - 10, my - 10, S + 20, S + 20, 96); ctx.fill();
      ctx.fillStyle = gr; ctx.beginPath(); ctx.roundRect(mx, my, S, S, 88); ctx.fill();
      ctx.fillStyle = '#f5e6c4'; ctx.font = `800 ${face.mark.length > 1 ? 200 : 240}px ${BF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(face.mark, c.width / 2, my + S / 2 + 10);
    }
    ctx.fillStyle = '#f5e6c4'; ctx.textAlign = 'center'; ctx.textBaseline = 'alphabetic';
    let fs = 150;
    ctx.font = `700 ${fs}px ${BF}`;
    while (fs > 60 && ctx.measureText(face.name).width > c.width - 80) { fs -= 6; ctx.font = `700 ${fs}px ${BF}`; }
    ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 12;
    ctx.fillText(cut(ctx, face.name, c.width - 60), c.width / 2, my + S + 60 + fs * 0.8);
    ctx.shadowBlur = 0;
    logoK.t.needsUpdate = true;
  }
  // ---------- плазма в кабинете руководителя: слайды «Доска», «Баннер», «Видео», «Показатели» ----------
  // Какой слайд сейчас и что на нём — решает руководитель (office-app.js), видят все в кабинете. Здесь только картинка.
  const pl = plan.plasma;
  // строится лицом к +z и поворачивается: rot — куда смотрит экран
  const standM = mat(0x27272a, { roughness: 0.5 }), oak = texMat('wood', 1, 0x5b3a26, { roughness: 0.45 });
  const plG = new THREE.Group(); plG.position.set(pl.x, 0, pl.z); plG.rotation.y = pl.rot; g.add(plG);
  // на стене (wall) — тонкий кронштейн; иначе — низкая тумба из ореха, плазма стоит на ней на ножках
  const sd = pl.stand || { w: 1.6, d: 0.45, h: 0.5 };
  const plPanelH = 0.18; // сенсорная панель управления под экраном, в одной рамке с ним
  const plY = pl.wall ? pl.y : sd.h + 0.1 + plPanelH + pl.h / 2;
  const tvZ = pl.wall ? 0 : -sd.d / 2 + 0.12; // экран ближе к стене, перед ним — место на тумбе
  if (pl.wall) {
    plG.add(box(0.5, 0.3, 0.04, standM, 0, plY, -0.02));
  } else {
    const lift = 0.08; // тумба на тонких ножках, «парит» над полом
    plG.add(box(sd.w, sd.h - lift, sd.d, oak, 0, lift + (sd.h - lift) / 2, 0));
    plG.add(box(sd.w + 0.02, 0.03, sd.d + 0.02, mat(0x1c1917, { roughness: 0.35 }), 0, sd.h + 0.015, 0)); // столешница
    const front = sd.d / 2 + 0.004, seam = mat(0x2b1a10, { roughness: 0.6 });
    for (const k of [-1, 0, 1]) plG.add(box(0.012, sd.h - lift - 0.08, 0.01, seam, k * sd.w / 4, lift + (sd.h - lift) / 2, front)); // фасады
    plG.add(box(sd.w - 0.1, 0.012, 0.01, mat(0x9a7b4f, { metalness: 0.6, roughness: 0.3 }), 0, sd.h - 0.07, front)); // латунная планка
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) plG.add(box(0.04, lift, 0.04, standM, sx * (sd.w / 2 - 0.12), lift / 2, sz * (sd.d / 2 - 0.08)));
    // ножки плазмы и саундбар
    for (const sx of [-1, 1]) plG.add(box(0.06, 0.1, 0.18, standM, sx * (pl.w / 2 - 0.35), sd.h + 0.08, tvZ));
    plG.add(box(Math.min(1.4, pl.w * 0.45), 0.07, 0.1, mat(0x18181b, { roughness: 0.5 }), 0, sd.h + 0.065, tvZ + 0.2));
    // мягкая подсветка за экраном
    const glow = new THREE.Mesh(new THREE.PlaneGeometry(pl.w + 0.5, pl.h + 0.4 + plPanelH), new THREE.MeshBasicMaterial({ color: 0x60a5fa, transparent: true, opacity: 0.12, depthWrite: false }));
    glow.position.set(0, plY - plPanelH / 2, tvZ - 0.06); plG.add(glow);
  }
  const plFrame = mat(0x0a0a0a, { roughness: 0.3, metalness: 0.4 });
  plG.add(box(pl.w + 0.06, pl.h + 0.06, 0.05, plFrame, 0, plY, tvZ + 0.02));
  const plPanel = { h: plPanelH, y: plY - (pl.h + 0.06) / 2 - plPanelH / 2 };
  plG.add(box(pl.w + 0.06, plPanelH, 0.05, plFrame, 0, plPanel.y, tvZ + 0.02));
  const plScreen = new THREE.Mesh(new THREE.PlaneGeometry(pl.w, pl.h)); // картинку даёт slideScreen ниже
  plScreen.position.set(0, plY, tvZ + 0.05);
  plG.add(plScreen);
  if (!pl.wall) { const plTurned = Math.abs(Math.sin(pl.rot)) > 0.5; wall(pl.x, pl.z, plTurned ? pl.stand.d : pl.stand.w, plTurned ? pl.stand.w : pl.stand.d); }

  // ---------- экраны со слайдами: плазма руководителя и большой экран у входа ----------
  // Слайды: доска проекта, баннер, видео YouTube (играет в iframe поверх экрана), показатели (только плазма).
  // Какой слайд сейчас и что на нём — решает office-app.js (руководитель или редакторы), видят все. Здесь только картинка.
  // Рисуем в «логических» пикселях высотой 1080 (холст масштабирует): на широком экране просто больше колонок.
  const SLIDE_NAME = { board: 'Доска проекта', banner: 'Баннер', video: 'Видео', stats: 'Показатели' };
  const navTex = (dir) => {
    const K = bossCanvas(256, 256), { ctx } = K;
    ctx.fillStyle = 'rgba(15,23,42,0.92)'; ctx.beginPath(); ctx.arc(128, 128, 120, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 8; ctx.strokeStyle = '#d4b06a'; ctx.stroke();
    ctx.lineWidth = 20; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#f8fafc';
    ctx.beginPath(); ctx.moveTo(128 - dir * 22, 82); ctx.lineTo(128 + dir * 26, 128); ctx.lineTo(128 - dir * 22, 174); ctx.stroke();
    K.t.needsUpdate = true;
    return K.t;
  };
  const navTexs = { '-1': navTex(-1), 1: navTex(1) };
  // маленькая кнопка панели управления: видна кнопка, а нажимается весь квадрат вокруг — пальцем попасть легко
  const NAV_R = 0.62; // радиус кнопки от половины квадрата
  const navBtnTex = (dir) => {
    const K = bossCanvas(256, 256), { ctx } = K, R = 128 * NAV_R;
    ctx.fillStyle = 'rgba(30,41,59,0.95)'; ctx.beginPath(); ctx.arc(128, 128, R, 0, Math.PI * 2); ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = '#d4b06a'; ctx.stroke();
    ctx.lineWidth = 14; ctx.lineCap = 'round'; ctx.lineJoin = 'round'; ctx.strokeStyle = '#f8fafc';
    ctx.beginPath(); ctx.moveTo(128 - dir * 14, 98); ctx.lineTo(128 + dir * 16, 128); ctx.lineTo(128 - dir * 14, 158); ctx.stroke();
    K.t.needsUpdate = true;
    return K.t;
  };
  const navBtnTexs = { '-1': navBtnTex(-1), 1: navBtnTex(1) };
  const fmtDue = (d) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(d || '')); return m ? `${m[3]}.${m[2]}` : ''; };
  const STAT_TILE = {
    doing: { label: 'В работе', col: '#60a5fa' },
    doneWeek: { label: 'Выполнено за 7 дней', col: '#4ade80' },
    overdue: { label: 'Просрочено', col: '#f87171' },
    open: { label: 'Открытых задач', col: '#f8fafc' },
    people: { label: 'Людей в работе', col: '#f8fafc' },
  };
  /**
   * mesh — плоскость экрана; parent, cx, cy, cz — где рядом с ней (в координатах parent, экран смотрит в +z) поставить
   * стрелки и подпись; w, h — размер экрана; px — ширина и высота холста; slides — какие слайды; which — 'boss' | 'hall'.
   * panel — сенсорная панель под экраном ({ y, h }: середина и высота): маленькие стрелки и подпись между ними — на ней,
   * а не за рамкой. Без panel — стрелки по бокам экрана, подпись над ним (чилл-зона).
   */
  function slideScreen({ mesh, parent, cx, cy, cz, w, h, px, slides, which, navGap = 0.32, panel = null }) {
    const K = bossCanvas(px.w, px.h), ctx = K.ctx, tex = K.t;
    const u = px.h / 1080, LW = px.w / u, LH = 1080;
    const scrMat = new THREE.MeshBasicMaterial({ map: tex });
    mesh.material = scrMat;
    mesh.userData.hit = { kind: 'slides', which, cab: which === 'boss' ? 0 : undefined };
    if (!wallHits.includes(mesh)) wallHits.push(mesh);
    // на панели: подпись по центру высотой в половину панели, кнопки вплотную по бокам от неё
    const capH = panel ? panel.h * 0.55 : 0.15, capW = capH * (1024 / 96);
    const btn = panel ? panel.h * 0.9 : 0;
    const nav = [-1, 1].map((dir) => {
      const m = panel
        ? new THREE.Mesh(new THREE.PlaneGeometry(btn, btn), new THREE.MeshBasicMaterial({ map: navBtnTexs[dir], transparent: true, alphaTest: 0.05 }))
        : new THREE.Mesh(new THREE.CircleGeometry(0.17, 48), new THREE.MeshBasicMaterial({ map: navTexs[dir], transparent: true }));
      if (panel) m.position.set(cx + dir * (capW / 2 + 0.03 + btn / 2 * NAV_R), panel.y, cz);
      else m.position.set(cx + dir * (w / 2 + navGap), cy, cz);
      m.userData.hit = { kind: 'slideNav', which, dir, cab: which === 'boss' ? 0 : undefined };
      m.visible = false;
      parent.add(m); wallHits.push(m);
      return m;
    });
    const capK = bossCanvas(1024, 96);
    const cap = new THREE.Mesh(new THREE.PlaneGeometry(capW, capH), new THREE.MeshBasicMaterial({ map: capK.t, transparent: true }));
    if (panel) cap.position.set(cx, panel.y, cz);
    else cap.position.set(cx, cy + h / 2 + (which === 'hall' ? 0.26 : 0.17), cz);
    parent.add(cap);
    let capKey = '';
    /** Подпись (на панели под экраном или над ним): название слайда и точки — какой из скольких */
    function drawCaption(label0, i, count) {
      const key = `${label0}:${i}:${count}:${window.BlockoI18n ? window.BlockoI18n.lang : ''}`;
      if (key === capKey) return;
      capKey = key;
      const c2 = capK.ctx, c = capK.c;
      c2.clearRect(0, 0, c.width, c.height);
      c2.fillStyle = 'rgba(15,23,42,0.9)'; c2.beginPath(); c2.roundRect(4, 4, c.width - 8, c.height - 8, 44); c2.fill();
      c2.font = `600 40px ${BF}`; c2.textBaseline = 'middle'; c2.textAlign = 'left';
      const label = tr(label0);
      const dotsW = count > 1 ? count * 30 : 0, tw = Math.min(c2.measureText(label).width, c.width - dotsW - 140);
      const x0 = (c.width - (tw + (dotsW ? 40 : 0) + dotsW)) / 2;
      c2.fillStyle = '#f8fafc'; c2.fillText(cut(c2, label, tw + 1), x0, c.height / 2 + 2);
      if (count > 1) Array.from({ length: count }).forEach((s, k) => {
        c2.fillStyle = k === i ? '#d4b06a' : 'rgba(148,163,184,0.45)';
        c2.beginPath(); c2.arc(x0 + tw + 40 + k * 30 + 9, c.height / 2, k === i ? 10 : 8, 0, Math.PI * 2); c2.fill();
      });
      capK.t.needsUpdate = true;
    }
    const begin = () => ctx.setTransform(u, 0, 0, u, 0, 0);
    // общий вид слайда: тёмный фон, золотая черта и заголовок
    function frame(title, right) {
      begin();
      const gr = ctx.createLinearGradient(0, 0, 0, LH); gr.addColorStop(0, '#0f172a'); gr.addColorStop(1, '#111827');
      ctx.fillStyle = gr; ctx.fillRect(0, 0, LW, LH);
      ctx.fillStyle = '#d4b06a'; ctx.fillRect(64, 58, 12, 56);
      ctx.fillStyle = '#f8fafc'; ctx.font = `700 54px ${BF}`; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(cut(ctx, tr(title), LW - 700), 98, 88);
      if (right) { ctx.fillStyle = '#94a3b8'; ctx.font = `500 32px ${BF}`; ctx.textAlign = 'right'; ctx.fillText(cut(ctx, right, 560), LW - 64, 90); }
    }
    function note(title, sub, icon) {
      frame(title);
      const X = LW / 2, Y = LH / 2;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (icon === 'play') {
        ctx.fillStyle = 'rgba(212,176,106,0.95)'; ctx.beginPath(); ctx.arc(X, Y - 90, 86, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.moveTo(X - 26, Y - 132); ctx.lineTo(X + 40, Y - 90); ctx.lineTo(X - 26, Y - 48); ctx.closePath(); ctx.fill();
      } else if (icon === 'image') {
        ctx.strokeStyle = 'rgba(212,176,106,0.95)'; ctx.lineWidth = 10; ctx.beginPath(); ctx.roundRect(X - 110, Y - 170, 220, 160, 18); ctx.stroke();
        ctx.fillStyle = 'rgba(212,176,106,0.95)'; ctx.beginPath(); ctx.moveTo(X - 84, Y - 34); ctx.lineTo(X - 24, Y - 104); ctx.lineTo(X + 22, Y - 56); ctx.lineTo(X + 48, Y - 80); ctx.lineTo(X + 86, Y - 34); ctx.closePath(); ctx.fill();
        ctx.beginPath(); ctx.arc(X + 50, Y - 128, 16, 0, Math.PI * 2); ctx.fill();
      }
      ctx.fillStyle = '#f8fafc'; ctx.font = `700 60px ${BF}`; ctx.fillText(cut(ctx, tr(sub[0] || ''), LW - 200), X, Y + 70);
      if (sub[1]) { ctx.fillStyle = '#94a3b8'; ctx.font = `500 38px ${BF}`; ctx.fillText(cut(ctx, tr(sub[1]), LW - 200), X, Y + 150); }
      tex.needsUpdate = true;
    }

    // доска: колонки вкладки в тёмном стиле; задачи нажимаются (office-app открывает задачу крупно)
    let hits = [];
    function board(columns, cards, users, tabName) {
      hits = [];
      const total = cards.filter((c) => !c.archived && columns.some((col) => String(col.id) === String(c.columnId))).length;
      frame(tabName ? `${tr('Доска')} · ${tabName}` : 'Доска проекта', total ? `${tr('задач')}: ${total}` : '');
      const cols = columns.slice(0, LW > 2200 ? 6 : 5);
      if (!cols.length) {
        ctx.fillStyle = '#94a3b8'; ctx.font = `500 44px ${BF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(tr('На этой вкладке пока нет колонок'), LW / 2, LH / 2);
        tex.needsUpdate = true; return;
      }
      const top = 160, gap = 28, side = 64, bottom = 56;
      const cw = (LW - side * 2 - gap * (cols.length - 1)) / cols.length;
      const TINT = ['#60a5fa', '#facc15', '#4ade80', '#f472b6', '#a78bfa', '#38bdf8'];
      const d = new Date(), tKey = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      cols.forEach((col, i) => {
        const x = side + i * (cw + gap);
        const list = cards.filter((c) => String(c.columnId) === String(col.id) && !c.archived).sort((a, b) => (a.order || 0) - (b.order || 0));
        const tint = TINT[i % TINT.length];
        ctx.fillStyle = 'rgba(30,41,59,0.72)'; ctx.beginPath(); ctx.roundRect(x, top, cw, LH - top - bottom, 22); ctx.fill();
        ctx.fillStyle = tint; ctx.beginPath(); ctx.roundRect(x, top, cw, 8, [22, 22, 0, 0]); ctx.fill();
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        const cnt = String(list.length);
        ctx.font = `700 28px ${BF}`;
        const cntW = ctx.measureText(cnt).width + 28;
        ctx.font = `700 36px ${BF}`;
        ctx.fillStyle = '#f8fafc'; ctx.fillText(cut(ctx, col.name || tr('Колонка'), cw - cntW - 64), x + 24, top + 56);
        ctx.font = `700 28px ${BF}`;
        ctx.fillStyle = 'rgba(148,163,184,0.18)'; ctx.beginPath(); ctx.roundRect(x + cw - 24 - cntW, top + 38, cntW, 38, 19); ctx.fill();
        ctx.fillStyle = '#cbd5e1'; ctx.textAlign = 'center'; ctx.fillText(cnt, x + cw - 24 - cntW / 2, top + 58);
        const cardH = 104, cardGap = 14, y0 = top + 104;
        const fit = Math.max(1, Math.floor((LH - bottom - 24 - y0 - 44) / (cardH + cardGap)));
        const show = list.length > fit + 1 ? list.slice(0, fit) : list.slice(0, fit + 1);
        show.forEach((c, k) => {
          const yy = y0 + k * (cardH + cardGap);
          ctx.fillStyle = '#0b1220'; ctx.beginPath(); ctx.roundRect(x + 16, yy, cw - 32, cardH, 16); ctx.fill();
          ctx.fillStyle = tint; ctx.beginPath(); ctx.roundRect(x + 16, yy, 7, cardH, [16, 0, 0, 16]); ctx.fill();
          ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
          ctx.fillStyle = '#e2e8f0'; ctx.font = `600 32px ${BF}`;
          ctx.fillText(cut(ctx, c.title || tr('Без названия'), cw - 76), x + 40, yy + 38);
          // кто делает и срок
          const who = (Array.isArray(c.tags) ? c.tags : []).map(String).filter((t) => /^tag_user_/.test(t)).map((t) => (users[t.slice(9)] || {}).name).filter(Boolean);
          const due = fmtDue(c.dueDate), late = due && String(c.dueDate).slice(0, 10) < tKey && i < cols.length - 1;
          ctx.font = `500 25px ${BF}`;
          let mx = x + 40;
          if (due) { ctx.fillStyle = late ? '#f87171' : '#94a3b8'; ctx.fillText(due, mx, yy + 78); mx += ctx.measureText(due).width + 22; }
          if (who.length) { ctx.fillStyle = '#d4b06a'; ctx.fillText(cut(ctx, who.join(', '), x + cw - 40 - mx), mx, yy + 78); }
          hits.push({ x: x + 16, y: yy, w: cw - 32, h: cardH, id: String(c.id) });
        });
        if (list.length > show.length) {
          ctx.fillStyle = '#94a3b8'; ctx.font = `500 28px ${BF}`; ctx.textAlign = 'left';
          ctx.fillText(`${tr('и ещё')} ${list.length - show.length}`, x + 26, y0 + show.length * (cardH + cardGap) + 22);
        }
      });
      if (columns.length > cols.length) { ctx.fillStyle = '#94a3b8'; ctx.font = `500 26px ${BF}`; ctx.textAlign = 'right'; ctx.fillText(`${tr('ещё колонок')}: ${columns.length - cols.length}`, LW - side, LH - 26); }
      tex.needsUpdate = true;
    }

    // показатели: плитки с цифрами, команда и план недели — что выбрал руководитель
    function stats(keys, f) {
      frame('Показатели', tr('за последние 7 дней'));
      const tiles = keys.filter((k) => STAT_TILE[k]);
      const panels = keys.filter((k) => k === 'team' || k === 'plan');
      if (!tiles.length && !panels.length) {
        ctx.fillStyle = '#94a3b8'; ctx.font = `500 44px ${BF}`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(tr('Руководитель выбирает показатели, нажав на плазму'), LW / 2, LH / 2);
        tex.needsUpdate = true; return;
      }
      const side = 64, gap = 28, top = 160, bottom = 56;
      let y = top;
      const sm = f.summary;
      if (tiles.length) {
        const th = panels.length ? 250 : LH - top - bottom;
        const tw = (LW - side * 2 - gap * (tiles.length - 1)) / tiles.length;
        tiles.forEach((k, i) => {
          const x = side + i * (tw + gap), t = STAT_TILE[k], n = sm[k];
          ctx.fillStyle = 'rgba(30,41,59,0.72)'; ctx.beginPath(); ctx.roundRect(x, y, tw, th, 22); ctx.fill();
          ctx.textAlign = 'left'; ctx.textBaseline = 'alphabetic';
          const big = panels.length ? 120 : 200;
          ctx.fillStyle = k === 'overdue' && !n ? '#64748b' : t.col; ctx.font = `800 ${big}px ${BF}`;
          ctx.fillText(String(n), x + 32, y + th / 2 + big * 0.36 - (panels.length ? 20 : 30));
          ctx.fillStyle = '#94a3b8'; ctx.font = `500 ${panels.length ? 30 : 38}px ${BF}`;
          const lab = k === 'people' ? `${tr(t.label)} · ${tr('из')} ${sm.team}` : k === 'overdue' && !n ? tr('Просроченных нет') : tr(t.label);
          ctx.fillText(cut(ctx, lab, tw - 56), x + 32, y + th - (panels.length ? 34 : 56));
        });
        y += th + gap;
      }
      if (!panels.length) { tex.needsUpdate = true; return; }
      const ph = LH - bottom - y;
      const pw = (LW - side * 2 - gap * (panels.length - 1)) / panels.length;
      panels.forEach((k, i) => {
        const x = side + i * (pw + gap);
        ctx.fillStyle = 'rgba(30,41,59,0.72)'; ctx.beginPath(); ctx.roundRect(x, y, pw, ph, 22); ctx.fill();
        ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
        ctx.fillStyle = '#f8fafc'; ctx.font = `700 36px ${BF}`; ctx.fillText(tr(k === 'team' ? 'Команда' : 'План недели'), x + 32, y + 50);
        const rowsTop = y + 110, rowH = Math.min(78, (ph - 130) / 6);
        const fitRows = Math.max(1, Math.floor((ph - 120) / rowH));
        if (k === 'team') {
          const right = x + pw - 32;
          ctx.fillStyle = '#64748b'; ctx.font = `500 24px ${BF}`; ctx.textAlign = 'right';
          ctx.fillText(tr('в работе'), right - 250, y + 52); ctx.fillText(tr('сделано · в срок'), right, y + 52);
          if (!f.team.length) { ctx.textAlign = 'left'; ctx.fillStyle = '#94a3b8'; ctx.font = `500 32px ${BF}`; ctx.fillText(cut(ctx, tr('Назначьте задачи людям — здесь появится их работа.'), pw - 64), x + 32, rowsTop + 20); }
          f.team.slice(0, fitRows).forEach((p, r) => {
            const yy = rowsTop + r * rowH + rowH / 2 - 10;
            ctx.textAlign = 'left';
            ctx.fillStyle = '#e2e8f0'; ctx.font = `600 32px ${BF}`; ctx.fillText(cut(ctx, p.name, pw - 420), x + 32, yy - (p.area ? 12 : 0));
            if (p.area) { ctx.fillStyle = '#d4b06a'; ctx.font = `500 22px ${BF}`; ctx.fillText(cut(ctx, p.area, pw - 420), x + 32, yy + 20); }
            ctx.textAlign = 'right';
            ctx.fillStyle = p.doing ? '#60a5fa' : '#475569'; ctx.font = `700 38px ${BF}`; ctx.fillText(String(p.doing), right - 250, yy);
            ctx.fillStyle = p.done ? '#4ade80' : '#475569'; ctx.fillText(String(p.done), right - 110, yy);
            ctx.fillStyle = p.onTime == null ? '#475569' : p.onTime >= 80 ? '#4ade80' : p.onTime >= 50 ? '#facc15' : '#f87171';
            ctx.font = `600 30px ${BF}`; ctx.fillText(p.onTime == null ? '—' : `${p.onTime}%`, right, yy);
          });
        } else {
          const lines = window.BlockoBossWall ? window.BlockoBossWall.planLines(f.plan.text) : [];
          if (!lines.length) { ctx.fillStyle = '#94a3b8'; ctx.font = `500 32px ${BF}`; ctx.fillText(cut(ctx, tr('Плана пока нет. Руководитель пишет его здесь.'), pw - 64), x + 32, rowsTop + 20); }
          lines.slice(0, fitRows).forEach((l, r) => {
            const yy = rowsTop + r * rowH + rowH / 2 - 10;
            ctx.fillStyle = '#d4b06a'; ctx.beginPath(); ctx.arc(x + 44, yy, 9, 0, Math.PI * 2); ctx.fill();
            ctx.fillStyle = '#e2e8f0'; ctx.font = `500 34px ${BF}`; ctx.fillText(cut(ctx, l, pw - 110), x + 70, yy);
          });
          if (lines.length > fitRows) { ctx.fillStyle = '#94a3b8'; ctx.font = `500 26px ${BF}`; ctx.fillText(`${tr('и ещё')} ${lines.length - fitRows}`, x + 70, y + ph - 30); }
        }
      });
      tex.needsUpdate = true;
    }

    // партия за игровым столиком: доска слева, кто играет и чей ход — справа (что видно зрителю)
    const GAME_NAME = { chess: 'Шахматы', checkers: 'Шашки', battleship: 'Морской бой', connect4: 'Четыре в ряд', reversi: 'Реверси' };
    const PIECE = { k: '\u265A', q: '\u265B', r: '\u265C', b: '\u265D', n: '\u265E', p: '\u265F' };
    function game(gm) {
      const nm = gm.names || {};
      frame(GAME_NAME[gm.kind] || 'Игра', `${tr('Столик')} ${(gm.table || 0) + 1}${gm.ai ? ` · ${tr('с ИИ')}` : ''}`);
      const b = String(gm.board || '');
      const top = 150, size = LH - top - 60;
      let x0 = 64;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      if (gm.kind === 'chess' || gm.kind === 'checkers' || gm.kind === 'reversi') {
        const cell = size / 8;
        for (let r = 0; r < 8; r++) for (let c = 0; c < 8; c++) {
          const dark = (r + c) % 2 === 1;
          ctx.fillStyle = gm.kind === 'reversi' ? '#166534' : dark ? (gm.kind === 'chess' ? '#b58863' : '#6b4f3a') : (gm.kind === 'chess' ? '#f0d9b5' : '#e9dcc4');
          ctx.fillRect(x0 + c * cell, top + r * cell, cell, cell);
          if (gm.kind === 'reversi') { ctx.strokeStyle = '#14532d'; ctx.lineWidth = 2; ctx.strokeRect(x0 + c * cell, top + r * cell, cell, cell); }
          const v = b[r * 8 + c] || '.';
          const cx2 = x0 + c * cell + cell / 2, cy2 = top + r * cell + cell / 2;
          if (gm.kind === 'chess' && v !== '.') {
            const white = v === v.toUpperCase();
            ctx.font = `${Math.round(cell * 0.8)}px "Segoe UI Symbol", "Noto Sans Symbols 2", "DejaVu Sans", serif`;
            ctx.lineWidth = 5; ctx.strokeStyle = white ? '#1f2937' : '#f8fafc'; ctx.fillStyle = white ? '#ffffff' : '#111827';
            ctx.strokeText(PIECE[v.toLowerCase()] || '', cx2, cy2 + cell * 0.05); ctx.fillText(PIECE[v.toLowerCase()] || '', cx2, cy2 + cell * 0.05);
          } else if (gm.kind !== 'chess' && v !== '0' && v !== '.') {
            const n = Number(v), light = gm.kind === 'reversi' ? n === 2 : n === 1 || n === 2;
            ctx.fillStyle = light ? '#f8fafc' : '#111827'; ctx.strokeStyle = light ? '#94a3b8' : '#475569'; ctx.lineWidth = 4;
            ctx.beginPath(); ctx.arc(cx2, cy2, cell * 0.38, 0, Math.PI * 2); ctx.fill(); ctx.stroke();
            if (gm.kind === 'checkers' && (n === 2 || n === 4)) { ctx.strokeStyle = '#d4b06a'; ctx.lineWidth = 7; ctx.beginPath(); ctx.arc(cx2, cy2, cell * 0.22, 0, Math.PI * 2); ctx.stroke(); }
          }
        }
        x0 += size;
      } else if (gm.kind === 'battleship') {
        // два поля: куда стрелял каждый игрок (корабли не видны, только попадания)
        const fs = (size - 70) , cell = Math.min(fs / 10, (LW * 0.62 - 40) / 20);
        [0, 1].forEach((k) => {
          const gx = x0 + k * (cell * 10 + 40), gy = top + 50;
          ctx.fillStyle = '#94a3b8'; ctx.font = `500 30px ${BF}`; ctx.textAlign = 'left';
          ctx.fillText(cut(ctx, `${tr('Стреляет')} ${nm[k + 1] || ''}`, cell * 10), gx, top + 18);
          for (let i = 0; i < 100; i++) {
            const v = b[k * 100 + i] || '.', x = gx + (i % 10) * cell, y = gy + Math.floor(i / 10) * cell;
            ctx.fillStyle = v === 's' ? '#7f1d1d' : v === 'h' ? '#dc2626' : '#1e3a5f';
            ctx.fillRect(x + 2, y + 2, cell - 4, cell - 4);
            if (v === 'm') { ctx.fillStyle = '#94a3b8'; ctx.beginPath(); ctx.arc(x + cell / 2, y + cell / 2, cell * 0.12, 0, Math.PI * 2); ctx.fill(); }
          }
        });
        x0 += cell * 20 + 40;
      } else if (gm.kind === 'connect4') {
        const cell = Math.min(size / 6, (LW * 0.55) / 7);
        ctx.fillStyle = '#1d4ed8'; ctx.beginPath(); ctx.roundRect(x0, top, cell * 7, cell * 6, 24); ctx.fill();
        for (let i = 0; i < 42; i++) {
          const v = b[i] || '0';
          ctx.fillStyle = v === '1' ? '#ef4444' : v === '2' ? '#facc15' : '#0f172a';
          ctx.beginPath(); ctx.arc(x0 + (i % 7) * cell + cell / 2, top + Math.floor(i / 7) * cell + cell / 2, cell * 0.38, 0, Math.PI * 2); ctx.fill();
        }
        x0 += cell * 7;
      }
      // справа: игроки и чей ход
      const sx = x0 + 70, sw = LW - sx - 64;
      const COLOR = { chess: ['белые', 'чёрные'], checkers: ['белые', 'чёрные'], reversi: ['чёрные', 'белые'] }[gm.kind];
      ctx.textAlign = 'left';
      [1, 2].forEach((p, k) => {
        const y = top + 60 + k * 150;
        const on = !gm.winner && !gm.waiting && gm.turn === p, won = gm.winner === p;
        ctx.fillStyle = on || won ? 'rgba(212,176,106,0.16)' : 'rgba(30,41,59,0.72)';
        ctx.beginPath(); ctx.roundRect(sx, y - 50, sw, 120, 20); ctx.fill();
        ctx.fillStyle = won ? '#4ade80' : on ? '#d4b06a' : '#f8fafc'; ctx.font = `700 44px ${BF}`;
        ctx.fillText(cut(ctx, nm[p] || (p === 2 && gm.waiting ? tr('ждём соперника') : ''), sw - 48), sx + 28, y);
        ctx.fillStyle = '#94a3b8'; ctx.font = `500 28px ${BF}`;
        ctx.fillText(cut(ctx, won ? tr('победа') : on ? tr('ходит') : COLOR ? tr(COLOR[k]) : '', sw - 48), sx + 28, y + 44);
      });
      ctx.fillStyle = '#94a3b8'; ctx.font = `500 30px ${BF}`;
      const line = gm.waiting ? 'Ждём соперника за столиком' : gm.winner === 3 ? 'Ничья' : gm.winner ? 'Партия окончена' : 'Идёт партия';
      ctx.fillText(cut(ctx, tr(line), sw), sx + 4, top + 400);
      tex.needsUpdate = true;
    }

    let bannerUrl = '', bannerImg = null, key = '';
    function cover(img) {
      ctx.setTransform(1, 0, 0, 1, 0, 0);
      ctx.fillStyle = '#0b0f19'; ctx.fillRect(0, 0, px.w, px.h);
      const k = Math.max(px.w / img.width, px.h / img.height);
      ctx.imageSmoothingQuality = 'high';
      ctx.drawImage(img, (px.w - img.width * k) / 2, (px.h - img.height * k) / 2, img.width * k, img.height * k);
      tex.needsUpdate = true;
    }
    /**
     * cfg: { mode, can, columns, cards, users, tab, image, videos, stats, face }.
     * can — этот человек переключает слайды и меняет их содержимое (руководитель; у большого экрана — редакторы).
     */
    function set(cfg = {}) {
      const mode = cfg.mode === 'game' && cfg.game ? 'game' : slides.includes(cfg.mode) ? cfg.mode : slides[0];
      mesh.material = scrMat;
      // у чилл-зоны слайды живые (видео и партии), подпись и точки задаёт office-app
      drawCaption(cfg.caption || SLIDE_NAME[mode] || '', cfg.index != null ? cfg.index : Math.max(0, slides.indexOf(mode)), cfg.count != null ? cfg.count : slides.length);
      nav.forEach((m) => { m.visible = !!cfg.can; });
      if (mode !== 'board') hits = [];
      const lang = window.BlockoI18n ? window.BlockoI18n.lang : '';
      if (mode === 'banner') {
        if (!cfg.image) { key = ''; bannerUrl = ''; note('Баннер', cfg.can ? ['Нажмите, чтобы выбрать картинку', 'PNG, JPG, WebP — любого размера, кадр выберете сами'] : ['Баннер пока не выбран', which === 'boss' ? 'Его ставит руководитель' : 'Его ставят руководитель и редакторы'], 'image'); return; }
        if (bannerUrl === cfg.image && bannerImg) { if (key !== `b${cfg.image}`) { key = `b${cfg.image}`; cover(bannerImg); } return; }
        bannerUrl = cfg.image; bannerImg = null; key = '';
        note('Баннер', ['Баннер загружается…'], 'image');
        const img = new Image(); img.crossOrigin = 'anonymous';
        img.onload = () => { if (bannerUrl !== cfg.image) return; bannerImg = img; key = `b${cfg.image}`; cover(img); };
        img.onerror = () => { if (bannerUrl === cfg.image) note('Баннер', ['Не получилось показать картинку', cfg.can ? 'Нажмите, чтобы загрузить её заново' : 'Её можно загрузить заново'], 'image'); };
        img.src = cfg.image;
        return;
      }
      const k = JSON.stringify([mode, lang, !!cfg.can, mode === 'video' ? cfg.videos : mode === 'stats' ? [cfg.stats, cfg.face] : mode === 'game' ? cfg.game : [cfg.tab, cfg.columns, cfg.cards, cfg.users]]);
      if (k === key) return;
      key = k;
      if (mode === 'video') {
        const n = (cfg.videos || []).length;
        if (!n) note('Видео', cfg.can ? ['Нажмите, чтобы добавить ссылку YouTube', 'Можно несколько роликов: играют по очереди и по кругу'] : ['Видео пока не выбрано', which === 'boss' ? 'Ролики ставит руководитель' : 'Ролики ставят руководитель и редакторы'], 'play');
        else note(which === 'chill' ? 'Релакс-видео' : 'Видео', [n > 1 ? `${tr('Роликов')}: ${n}` : 'Ролик YouTube', which === 'boss' ? 'Играет, пока вы в кабинете' : which === 'chill' ? 'Играет, пока вы в чилл-зоне' : 'Подойдите ближе: играет без звука по кругу'], 'play');
      } else if (mode === 'game') game(cfg.game);
      else if (mode === 'stats') stats(cfg.stats || [], cfg.face || { summary: { doing: 0, open: 0, doneWeek: 0, overdue: 0, people: 0, team: 0 }, team: [], plan: { text: '' } });
      else board(cfg.columns || [], cfg.cards || [], cfg.users || {}, cfg.tab || '');
    }
    /** Задача под точкой экрана (uv из raycast): id или '' */
    function cardAt(uv) {
      if (!uv) return '';
      const x = uv.x * LW, y = (1 - uv.y) * LH;
      const hh = hits.find((b) => x >= b.x && x <= b.x + b.w && y >= b.y && y <= b.y + b.h);
      return hh ? hh.id : '';
    }
    set({ mode: 'board' });
    return { set, cardAt, hole: (on) => { mesh.material = on ? holeMat : scrMat; }, canvas: K.c, css: { w: Math.round(px.w / 1.5), h: Math.round(px.h / 1.5) } };
  }
  const SL = {
    boss: slideScreen({ mesh: plScreen, parent: plG, cx: 0, cy: plY, cz: tvZ + 0.07, w: pl.w, h: pl.h, px: { w: 1920, h: 1080 }, slides: ['board', 'banner', 'video', 'stats'], which: 'boss', panel: plPanel }),
    chill: slideScreen({ mesh: rxScreen, parent: g, cx: rx.x, cy: rx.y, cz: rx.z + 0.07, w: rx.w, h: rx.h, px: { w: 1920, h: 1080 }, slides: ['video'], which: 'chill', navGap: 0.3 }),
    hall: slideScreen({ mesh: screen, parent: g, cx: scrX, cy: 2.0, cz: wz + 0.245, w: scrW, h: scrH, px: { w: 2400, h: 960 }, slides: ['board', 'banner', 'video'], which: 'hall', panel: scrPanel }),
  };

  // ---------- тонировка и замок: окна директора на улицу, стеклянные двери-заслонки, пульты у входа изнутри ----------
  const cabB = plan.cabins[0];
  const ezIn = D / 2 - 0.4, exIn = W / 2 - 0.4;
  // окна директора на улицу (север и восток): тёмная плёнка изнутри, насыщенность регулируется
  const streetMat = new THREE.MeshBasicMaterial({ color: 0x0b1220, transparent: true, opacity: 0, depthWrite: false, side: THREE.DoubleSide });
  const streetFilm = [];
  {
    const FHH = Office.TOWER.FH - Office.TOWER.SLAB, r = cabB.rect;
    const north = new THREE.Mesh(new THREE.PlaneGeometry(r.x2 - r.x1, FHH), streetMat);
    north.position.set((r.x1 + r.x2) / 2, FHH / 2, -D / 2 + 0.14);
    const east = new THREE.Mesh(new THREE.PlaneGeometry(r.z2 - r.z1, FHH), streetMat);
    east.rotation.y = -Math.PI / 2; east.position.set(W / 2 - 0.14, FHH / 2, (r.z1 + r.z2) / 2);
    for (const m of [north, east]) { m.renderOrder = 3; m.visible = false; g.add(m); streetFilm.push(m); }
  }
  // переговорная и зал: проём без двери; закрыли изнутри — в проёме тёмная стеклянная заслонка, войти нельзя
  const lockMat = new THREE.MeshStandardMaterial({ color: 0x1e293b, transparent: true, opacity: 0.85, roughness: 0.15, metalness: 0.2, depthWrite: false, side: THREE.DoubleSide });
  const lockParts = {};
  for (const key of ['meeting', 'hall']) {
    const d = plan.doors[key];
    if (!d) continue;
    const len = d.z2 - d.z1, cz = (d.z1 + d.z2) / 2;
    const panel = new THREE.Group();
    const glassP = new THREE.Mesh(new THREE.BoxGeometry(0.04, GH - 0.06, len), lockMat); glassP.position.y = (GH - 0.06) / 2; glassP.renderOrder = 2;
    const sign = textPlane('🔒', 0.36, 0.36, { bg: '#0f172a', color: '#f5e6c4', px: 200 });
    sign.rotation.y = Math.PI / 2; sign.position.set(0.03, 1.55, 0);
    const sign2 = sign.clone(); sign2.rotation.y = -Math.PI / 2; sign2.position.x = -0.03;
    panel.add(glassP, sign, sign2);
    panel.position.set(d.x, 0, cz); panel.visible = false; panel.userData.frame = true; g.add(panel);
    const r = { x1: x + d.x - 0.12, z1: z + d.z1, x2: x + d.x + 0.12, z2: z + d.z2, lv: level, room: idx, lock: key, off: true };
    walls.push(r); mine.push(r);
    lockParts[key] = { panel, r };
  }
  // пульты у входа изнутри: «Стёкла» (тонировка) и «Замок»; у директора — ещё «Окна на улицу». Нажатие — окно настройки
  const panels = [];
  const panelAt = (key, px, pz, rot) => {
    const c = document.createElement('canvas'); c.width = 512; c.height = 320;
    const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4; textures.push(tex);
    const m = new THREE.Mesh(new THREE.PlaneGeometry(0.42, 0.26), new THREE.MeshBasicMaterial({ map: tex, transparent: true }));
    m.rotation.y = rot; m.position.set(px, 1.35, pz);
    m.userData.hit = { kind: 'roomPanel', room: key, cab: key === 'c0' ? 0 : undefined };
    g.add(m); wallHits.push(m);
    const p = { key, m, c, tex, spot: { x: x + px + Math.sin(rot) * 0.9, z: z + pz + Math.cos(rot) * 0.9 }, state: '' };
    panels.push(p);
    return p;
  };
  {
    const d = cabB.door; // западная стена директора, дверь у южного конца; пульт — севернее двери, на стене изнутри
    panelAt('c0', d.x + 0.2, d.z1 - 0.3, Math.PI / 2); // перед ореховыми панелями и краем логотипа
    for (const key of ['meeting', 'hall']) {
      const dd = plan.doors[key];
      if (dd) panelAt(key, dd.x - 0.05, dd.z1 - 0.5, -Math.PI / 2);
    }
  }
  const trp2 = (v) => (window.BlockoI18n ? window.BlockoI18n.t(v) : v);
  function drawPanel(p, tint, locked, street) {
    const key = `${tint.toFixed(2)}|${locked}|${street == null ? '' : street.toFixed(2)}|${window.BlockoI18n ? window.BlockoI18n.lang : ''}`;
    if (key === p.state) return;
    p.state = key;
    const ctx = p.c.getContext('2d');
    ctx.clearRect(0, 0, 512, 320);
    ctx.fillStyle = '#0f172a'; ctx.beginPath(); ctx.roundRect(4, 4, 504, 312, 36); ctx.fill();
    ctx.lineWidth = 6; ctx.strokeStyle = '#d4b06a'; ctx.beginPath(); ctx.roundRect(10, 10, 492, 300, 30); ctx.stroke();
    const btn = (bx, label, on, color, icon) => {
      ctx.fillStyle = on ? color : '#1e293b'; ctx.beginPath(); ctx.roundRect(bx, 40, 200, 170, 26); ctx.fill();
      ctx.fillStyle = on ? '#ffffff' : '#94a3b8'; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.font = '700 72px Inter, system-ui, sans-serif'; ctx.fillText(icon, bx + 100, 115);
      ctx.font = '600 30px Inter, system-ui, sans-serif'; ctx.fillStyle = '#e2e8f0'; ctx.fillText(trp2(label), bx + 100, 250);
    };
    btn(36, 'Стёкла', tint > 0.01, '#334155', '◐');
    btn(276, 'Замок', locked, '#b91c1c', locked ? '🔒' : '🔓');
    p.tex.needsUpdate = true;
  }
  const TINT_BASE = new THREE.Color(0xdbeafe), TINT_DARK = new THREE.Color(0x0b1220);
  const glassNow = { meeting: 0, hall: 0, c0: 0, street: 0 };
  let locksNow = {};
  const ghostHide = new Set();
  function paintTint(m, lv) {
    m.color.lerpColors(TINT_BASE, TINT_DARK, lv);
    m.opacity = 0.2 + 0.77 * lv;
  }
  /**
   * Тонировка: levels — { meeting, hall, c0, street } от 0 (прозрачно) до 1. Сильно затемнённую комнату
   * снаружи не видно: нет даже силуэтов мебели.
   */
  function setGlass(levels) {
    for (const k of Object.keys(glassNow)) glassNow[k] = Math.max(0, Math.min(1, Number((levels || {})[k]) || 0));
    for (const [k, m] of tintMats) paintTint(m, Math.max(...k.split('+').map((q) => glassNow[q] || 0)));
    streetMat.opacity = 0.92 * glassNow.street;
    for (const f of streetFilm) f.visible = glassNow.street > 0.01;
    ghostHide.clear();
    for (const k of ['meeting', 'hall', 'c0']) if (glassNow[k] >= 0.5) ghostHide.add(k);
    for (const [name, gh] of ghosts) { const zg = zoneGroups.get(name); gh.visible = !!zg && !zg.visible && !ghostHide.has(name); }
    paintPanels();
  }
  /** Замки: { meeting|hall|c0: uid } — кто закрыл изнутри. me — свой uid, inside — в какой я комнате */
  function setLocks(locks, me, inside) {
    locksNow = locks || {};
    for (const [k, lp] of Object.entries(lockParts)) {
      const by = locksNow[k];
      lp.panel.visible = !!by;
      lp.r.off = !by || by === me || inside === k; // изнутри выйти можно всегда, закрывший входит и выходит
    }
    paintPanels();
  }
  function paintPanels() {
    for (const p of panels) drawPanel(p, glassNow[p.key] || 0, !!locksNow[p.key], p.key === 'c0' ? glassNow.street : null);
  }
  paintPanels();

  // ---------- зоны: что рисовать, когда герой в кабинете, переговорной, зале или в общем пространстве ----------
  // Стены, стекло, пол и всё большое — каркас, его видно всегда. Мебель и вещи — по зонам.
  const zoneObjs = [];
  {
    g.updateMatrixWorld(true);
    const bx = new THREE.Box3(), sz = new THREE.Vector3(), cn = new THREE.Vector3();
    const IN = 0.25; // таблички и вещи на самой линии стекла — каркас: их видно из коридора
    const inR = (r, px, pz) => r && px > r.x1 + IN && px < r.x2 - IN && pz > r.z1 + IN && pz < r.z2 - IN;
    // кабинет: у сплошной стены (wallX) вещи висят на самой стене — они его, а не коридора
    const inCab = (c, px, pz) => {
      const r = c.rect;
      if (!(pz > r.z1 + IN && pz < r.z2 - IN)) return false;
      const lo = Math.abs(c.wallX - r.x1) < 0.01 ? r.x1 - 0.3 : r.x1 + IN;
      const hi = Math.abs(c.wallX - r.x2) < 0.01 ? r.x2 + 0.3 : r.x2 - IN;
      return px > lo && px < hi;
    };
    const zoneAt = (px, pz) => {
      for (const c of plan.cabins) if (inCab(c, px, pz)) return `c${c.i}`;
      if (inR(plan.meeting, px, pz)) return 'meeting';
      if (inR(plan.hall, px, pz)) return 'hall';
      return 'open';
    };
    const classify = (o, depth) => {
      if (o.userData && o.userData.zone) { zoneObjs.push({ o, zone: o.userData.zone }); return; } // вещь сама знает свою зону
      if (o.userData && o.userData.frame) return; // каркас: таблички на дверях видно из коридора, даже когда кабинет спрятан
      bx.setFromObject(o);
      if (bx.isEmpty()) return; // свет и пустые группы — каркас
      bx.getSize(sz); bx.getCenter(cn);
      const thinTall = Math.min(sz.x, sz.z) < 0.3 && sz.y > 1.8; // стены, стекло, двери
      if (thinTall) return;
      if (Math.max(sz.x, sz.z) <= 7) { zoneObjs.push({ o, zone: zoneAt(cn.x - x, cn.z - z) }); return; }
      if (o.children && o.children.length && depth < 3) for (const ch of o.children) classify(ch, depth + 1);
    };
    for (const ch of [...g.children]) classify(ch, 0);
  }
  // Каждая зона — своя группа: прячем группу, а видимость самих вещей (часы, картина, своё на стене) не трогаем
  const zoneGroups = new Map();
  for (const it of zoneObjs) {
    let zg = zoneGroups.get(it.zone);
    if (!zg) { zg = new THREE.Group(); zg.name = `zone:${it.zone}`; g.add(zg); zoneGroups.set(it.zone, zg); }
    zg.attach(it.o);
  }
  // Силуэт зоны: вся её мебель одной лёгкой полупрозрачной сеткой (один вызов отрисовки, без теней и света).
  // Виден, когда сама зона спрятана: из коридора видно, что в кабинете стоит, а не пустая коробка.
  const ghostMat = new THREE.MeshBasicMaterial({ color: 0xcbd5e1, transparent: true, opacity: 0.2, depthWrite: false });
  const ghosts = new Map();
  {
    g.updateMatrixWorld(true);
    const inv = new THREE.Matrix4().copy(g.matrixWorld).invert();
    const m4 = new THREE.Matrix4();
    for (const [name, zg] of zoneGroups) {
      const arrays = [];
      let n = 0;
      zg.traverse((o) => {
        if (!o.isMesh || !o.geometry || !o.geometry.attributes.position) return;
        const mt = Array.isArray(o.material) ? o.material[0] : o.material;
        if (mt && mt.transparent && mt.opacity < 0.6) return; // стекло и подсветка — не силуэт
        const geo = o.geometry.index ? o.geometry.toNonIndexed() : o.geometry.clone();
        geo.applyMatrix4(m4.multiplyMatrices(inv, o.matrixWorld));
        arrays.push(geo.attributes.position.array); n += geo.attributes.position.array.length;
        geo.dispose();
      });
      if (!n) continue;
      const pos = new Float32Array(n);
      let off = 0;
      for (const a of arrays) { pos.set(a, off); off += a.length; }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      geo.computeBoundingSphere();
      const gm = new THREE.Mesh(geo, ghostMat);
      gm.visible = false; gm.renderOrder = 2;
      g.add(gm); ghosts.set(name, gm);
    }
  }
  let zoneNow = '';
  /** Показать только свою зону: в кабинете — кабинет, в переговорной или зале — комнату, иначе общее пространство */
  function setZone(zone) {
    if (zone === zoneNow) return;
    zoneNow = zone;
    for (const [name, zg] of zoneGroups) {
      zg.visible = !zone || name === zone;
      const gh = ghosts.get(name);
      if (gh) gh.visible = !zg.visible && !ghostHide.has(name);
    }
  }

  return {
    setZone, zoneOf: (sx, sz) => Office.zoneOf(plan, sx - x, sz - z),
    setGlass, setLocks, panelSpots: panels.map((p) => ({ room: p.key, x: p.spot.x, z: p.spot.z })),
    /** Внутри ли точка кабинета директора (для двери: изнутри выйти можно всегда) */
    inBoss: (sx, sz) => Office.zoneOf(plan, sx - x, sz - z) === 'c0',
    chillAt: (sx, sz, fade) => Office.chillLevel(plan, sx - x, sz - z, fade), // fade — за сколько метров до зоны уже «рядом»
    doorSpots: cabDoors.map((dd) => ({ i: dd.i, x: x + (dd.axis === 'x' ? dd.cx : dd.c.door.x), z: z + dd.cz })),
    slides: SL, screenMesh: screen,
    setShow, showRooms: () => Object.keys(showScr),
    /** Размер холста под экран комнаты и «перерисовал — обнови текстуру» */
    showCanvasSize: (room) => (showScr[room] ? { w: showScr[room].c.width, h: showScr[room].c.height } : null),
    markShow: (room) => { const S2 = showScr[room]; if (S2 && S2.vt && S2.vt.isCanvasTexture) S2.vt.needsUpdate = true; },
    relaxMesh: rxScreen, relaxPx: SL.chill.css, relaxSize: { w: rx.w, h: rx.h }, relaxSpot: { x: x + rx.spot.x, z: z + rx.spot.z },
    drawLogo, paintBoardOn: (cv, columns, cards) => paintTasks(cv, { needsUpdate: false }, columns, cards), plasmaMesh: plScreen, plasmaPx: SL.boss.css, plasmaSize: { w: pl.w, h: pl.h },
    plasmaSpot: { x: x + pl.spot.x, z: z + pl.spot.z }, screenPx: SL.hall.css, screenSize: { w: scrW, h: scrH },
    idx, level, y, x, z, W, D, desks, chairs, name, canvas, plan,
    // для GPS: всё, обо что можно удариться на этом этаже (живой список: офис перестроили — он другой), и мягкая мебель
    navHard: mine, navSoft: navSoft.concat(chairs.filter((c) => c.kind !== 'sofa').map((c) => ({ x1: c.x - 0.3, z1: c.z - 0.3, x2: c.x + 0.3, z2: c.z + 0.3 }))),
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
    drawBoard, drawTeam, updateDoors, drawPlate: (i, name, st, mine) => cabDoors[i] && drawPlate(cabDoors[i], name, st, !!mine),
    // вещи на стене кабинетов: что нажали (raycast) и чем их заполнить
    wallHits, setMine, drawMine, tickWall, setPicture, setLook,
    setVisible(on) { g.visible = !!on; },
    /** Новый год внутри: ёлочка в центре свободной зоны, гирлянда над стеной команды, венок у лифта (строится только в сезон) */
    setNewYear(on) {
      on = !!on;
      if (on && !nyDecor) {
        const wk = plan.work;
        nyDecor = makeOfficeNewYear({ tree: { x: (wk.x1 + wk.x2) / 2, z: (wk.z1 + wk.z2) / 2 }, teamWall: plan.teamWall, lift: { x: core.x2, z: core.cz } });
        g.add(nyDecor.group);
        nyDecor.walls = nyDecor.rects.map((r) => ({ x1: x + r.x - r.w / 2, z1: z + r.z - r.d / 2, x2: x + r.x + r.w / 2, z2: z + r.z + r.d / 2, lv: level, room: idx }));
      }
      if (!nyDecor || nyDecor.on === on) return;
      nyDecor.on = on;
      nyDecor.group.visible = on;
      // столкновения и GPS: ёлку и подарки обходят, только пока они стоят
      for (const r of nyDecor.walls) {
        if (on) { walls.push(r); mine.push(r); } else { for (const list of [walls, mine]) { const i = list.indexOf(r); if (i >= 0) list.splice(i, 1); } }
      }
    },
    newYearTick(night, t) { if (nyDecor && nyDecor.on) nyDecor.update(night, t); },
    newYearGifts: () => (nyDecor && nyDecor.on ? nyDecor.giftMeshes : []),
    dispose() {
      scene.remove(g);
      disposeGroup(g);
      for (const t of textures) t.dispose();
      gm.dispose();
      for (const m of Object.values(genM)) m.dispose();
      if (mineK) for (const m of Object.values(mineK.m)) m.dispose();
      for (const cw of cabWall) { cw.picMat.dispose(); cw.world.material.dispose(); }
      for (const l of lamps) l.m.dispose();
      for (const d of desks) d.screen.dispose();
      for (const r of mine) { const i = walls.indexOf(r); if (i >= 0) walls.splice(i, 1); }
    },
  };
}
