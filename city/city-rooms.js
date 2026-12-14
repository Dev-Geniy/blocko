// Офисы на этажах бизнес-центра: одна комната на вкладку доски.
// Комнаты стоят в стороне от города (за его краем), лифт переносит героя туда и обратно.
// Только картинка и геометрия; кто где сидит, решает city-app.js.
import { THREE, labelSprite } from './city-world.js';

const Office = window.BlockoCityOffice;
const ROOM_X = 440, ROOM_STEP = 90, LOW = 1.1;
const mat = (color, extra = {}) => new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...extra });
function box(w, h, d, m) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), m);
  mesh.castShadow = true; mesh.receiveShadow = true;
  return mesh;
}
const hex = (n) => `#${n.toString(16).padStart(6, '0')}`;

function textPlane(text, w, h, { bg = '#ffffff', color = '#18181b', px = 64 } = {}) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * px); c.height = Math.round(h * px);
  const ctx = c.getContext('2d');
  ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height);
  let size = Math.round(c.height * 0.55);
  ctx.font = `700 ${size}px Inter, system-ui, sans-serif`;
  while (ctx.measureText(text).width > c.width * 0.9 && size > 10) { size -= 2; ctx.font = `700 ${size}px Inter, system-ui, sans-serif`; }
  ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  ctx.fillText(text, c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex }));
}

function cut(ctx, text, max) {
  let t = String(text || '');
  if (ctx.measureText(t).width <= max) return t;
  while (t.length > 1 && ctx.measureText(`${t}…`).width > max) t = t.slice(0, -1);
  return `${t}…`;
}

/**
 * Комната этажа. idx — номер этажа (0 — первый офисный), walls — общий список стен города.
 * Возвращает { x, z, W, D, desks, elevator, inside(p), drawBoard(columns, cards), dispose() }.
 */
export function buildRoom(scene, walls, idx, { name, seats, theme = 'light' }) {
  const T = Office.THEMES[theme] || Office.THEMES.light;
  const grid = Office.deskGrid(seats);
  const { W, D } = grid;
  const x = ROOM_X + idx * ROOM_STEP, z = 0;
  const g = new THREE.Group();
  const mine = [];
  const wall = (cx, cz, w, d) => { const r = { x1: x + cx - w / 2, z1: z + cz - d / 2, x2: x + cx + w / 2, z2: z + cz + d / 2, room: idx }; walls.push(r); mine.push(r); };

  const slab = box(W + 8, 0.6, D + 8, mat(0xd4d4d8)); slab.position.y = -0.3; g.add(slab);
  const carpet = new THREE.Mesh(new THREE.PlaneGeometry(W, D), mat(T.carpet)); carpet.rotation.x = -Math.PI / 2; carpet.position.y = 0.02; carpet.receiveShadow = true; g.add(carpet);
  // Низкие стены по бокам и спереди (чтобы камера видела комнату), высокая стена с экраном сзади
  const wallMat = mat(T.wall);
  const screenW = Math.min(W - 6, 18), screenH = screenW * 0.5;
  const backH = screenH + 4.2;
  const back = box(W, backH, 0.4, wallMat); back.position.set(0, backH / 2, -D / 2); g.add(back);
  for (const sx of [-1, 1]) { const s = box(0.4, LOW, D, wallMat); s.position.set(sx * W / 2, LOW / 2, 0); g.add(s); }
  const front = box(W, LOW, 0.4, wallMat); front.position.set(0, LOW / 2, D / 2); g.add(front);
  wall(0, -D / 2, W, 0.6); wall(-W / 2, 0, 0.6, D); wall(W / 2, 0, 0.6, D); wall(0, D / 2, W, 0.6);

  // Название вкладки на стене и большой экран с доской
  const sign = textPlane(name, Math.min(W - 4, 14), 1.4, { bg: hex(T.accent), color: '#ffffff' });
  sign.position.set(0, 1.2 + screenH + 1.6, -D / 2 + 0.22); g.add(sign);
  const canvas = document.createElement('canvas'); canvas.width = 1280; canvas.height = 640;
  const tex = new THREE.CanvasTexture(canvas); tex.colorSpace = THREE.SRGBColorSpace;
  const frame = box(screenW + 0.4, screenH + 0.4, 0.15, mat(0x18181b)); frame.position.set(0, 1.2 + screenH / 2, -D / 2 + 0.25); g.add(frame);
  const screen = new THREE.Mesh(new THREE.PlaneGeometry(screenW, screenH), new THREE.MeshBasicMaterial({ map: tex }));
  screen.position.set(0, 1.2 + screenH / 2, -D / 2 + 0.34); g.add(screen);

  // Столы: первый — руководителя
  const deskMat = mat(T.desk), bossMat = mat(T.boss), legMat = mat(0x71717a);
  const desks = grid.spots.map((sp, i) => {
    const t = new THREE.Group();
    const w = sp.boss ? 3.8 : 3;
    const top = new THREE.Mesh(new THREE.BoxGeometry(w, 0.12, 1.4), sp.boss ? bossMat : deskMat); top.position.y = 1.0; top.castShadow = true; t.add(top);
    const leg = new THREE.Mesh(new THREE.BoxGeometry(w - 0.4, 1, 0.1), legMat); leg.position.set(0, 0.5, -0.6); t.add(leg);
    const scr = new THREE.Mesh(new THREE.BoxGeometry(1.4, 0.85, 0.08), mat(0x18181b, { emissive: 0x3b82f6, emissiveIntensity: 0.15 }));
    scr.position.set(0, 1.55, -0.45); t.add(scr);
    if (sp.boss) { const l = labelSprite('Стол руководителя', { size: 20, scale: 0.55 }); l.position.set(0, 2.6, -0.4); t.add(l); }
    t.position.set(sp.dx, 0, sp.dz); g.add(t);
    wall(sp.dx, sp.dz - 0.1, w, 1.2);
    return { i, boss: sp.boss, x: x + sp.dx, z: z + sp.dz, seat: { x: x + sp.dx, z: z + sp.dz + 1.3 }, screen: scr.material, busy: false, tag: null, group: t };
  });

  // Лифт у входа
  const lift = box(3.2, 3.4, 0.3, mat(0xd4d4d8, { metalness: 0.6, roughness: 0.3 })); lift.position.set(0, 1.7, D / 2 - 0.3); g.add(lift);
  const liftLabel = labelSprite('Лифт', { size: 22, scale: 0.7 }); liftLabel.position.set(0, 4, D / 2 - 0.3); g.add(liftLabel);

  g.position.set(x, 0, z);
  scene.add(g);

  function drawBoard(columns, cards) {
    const ctx = canvas.getContext('2d');
    const Wc = canvas.width, Hc = canvas.height;
    ctx.fillStyle = '#f4f4f5'; ctx.fillRect(0, 0, Wc, Hc);
    const cols = columns.slice(0, 6);
    if (!cols.length) {
      ctx.fillStyle = '#71717a'; ctx.font = '500 36px Inter, system-ui, sans-serif'; ctx.textAlign = 'center';
      ctx.fillText('На этой вкладке пока нет колонок', Wc / 2, Hc / 2);
    }
    const gap = 16, cw = (Wc - gap * (cols.length + 1)) / Math.max(1, cols.length);
    cols.forEach((col, i) => {
      const cx = gap + i * (cw + gap);
      const list = cards.filter((c) => String(c.columnId) === String(col.id) && !c.archived).sort((a, b) => (a.order || 0) - (b.order || 0));
      ctx.fillStyle = '#ffffff'; ctx.beginPath(); ctx.roundRect(cx, gap, cw, Hc - gap * 2, 14); ctx.fill();
      ctx.fillStyle = '#18181b'; ctx.font = '700 26px Inter, system-ui, sans-serif'; ctx.textAlign = 'left'; ctx.textBaseline = 'middle';
      ctx.fillText(cut(ctx, `${col.name || 'Колонка'} · ${list.length}`, cw - 24), cx + 12, gap + 28);
      const show = list.slice(0, 9);
      show.forEach((c, k) => {
        const y = gap + 58 + k * 58;
        ctx.fillStyle = '#eff6ff'; ctx.beginPath(); ctx.roundRect(cx + 8, y, cw - 16, 50, 10); ctx.fill();
        ctx.fillStyle = '#27272a'; ctx.font = '500 21px Inter, system-ui, sans-serif';
        ctx.fillText(cut(ctx, c.title || 'Без названия', cw - 36), cx + 18, y + 25);
      });
      if (list.length > show.length) { ctx.fillStyle = '#71717a'; ctx.font = '500 20px Inter, system-ui, sans-serif'; ctx.fillText(`и ещё ${list.length - show.length}`, cx + 14, gap + 58 + show.length * 58 + 18); }
    });
    if (columns.length > cols.length) { ctx.fillStyle = '#71717a'; ctx.font = '500 20px Inter, system-ui, sans-serif'; ctx.textAlign = 'right'; ctx.fillText(`ещё колонок: ${columns.length - cols.length}`, Wc - 20, Hc - 8); }
    tex.needsUpdate = true;
  }
  drawBoard([], []);

  return {
    idx, x, z, W, D, desks, name,
    elevator: { x, z: z + D / 2 - 2.2 },
    inside: (p) => Math.abs(p.x - x) < W / 2 + 4 && Math.abs(p.z - z) < D / 2 + 4,
    drawBoard,
    dispose() {
      scene.remove(g);
      g.traverse((o) => { if (o.geometry) o.geometry.dispose(); if (o.material && o.material.map) o.material.map.dispose(); });
      for (const r of mine) { const i = walls.indexOf(r); if (i >= 0) walls.splice(i, 1); }
    },
  };
}
