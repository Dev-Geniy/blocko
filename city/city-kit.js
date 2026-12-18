// Общие заготовки сцены Blocko Office: материалы, коробки, надписи.
// Отдельный модуль, чтобы файлы зданий, домов и мебели не зависели друг от друга по кругу.
import * as THREE from 'https://cdn.jsdelivr.net/npm/three@0.170.0/build/three.module.js';

export { THREE };

export function hashStr(s) {
  let h = 2166136261;
  for (let i = 0; i < String(s).length; i++) { h ^= String(s).charCodeAt(i); h = Math.imul(h, 16777619); }
  return h >>> 0;
}

export function colorOf(id) {
  const hues = [217, 239, 199, 160, 32, 350, 262, 142, 12, 188];
  return new THREE.Color().setHSL(hues[hashStr(id) % hues.length] / 360, 0.62, 0.52);
}

// Материалы без обрезки общие по цвету и настройкам: так меньше памяти и переключений на видеокарте
const shared = new Map();
export function mat(color, extra = {}) {
  const key = `${color}|${JSON.stringify(extra)}`;
  if (!shared.has(key)) shared.set(key, new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, ...extra }));
  return shared.get(key);
}
/** Материал, который режется плоскостью (срез этажа или крыши там, где стоит герой) */
export function clipMat(plane, color, extra = {}) {
  return new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, clippingPlanes: [plane], clipShadows: true, ...extra });
}

export function box(w, h, d, material, x = 0, y = 0, z = 0, { cast = true, receive = true } = {}) {
  const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), typeof material === 'object' ? material : mat(material));
  m.position.set(x, y, z);
  m.castShadow = cast; m.receiveShadow = receive;
  return m;
}

/**
 * Коробка со скруглёнными рёбрами, стоящая на полу (y — низ): мебель выглядит мягче.
 * Геометрия общая для одинаковых размеров и не освобождается при перестройке комнат.
 */
const softGeo = new Map();
export function softBlock(w, h, d, material, x = 0, y = 0, z = 0, { r = 0.05, cast = true, receive = true } = {}) {
  const b = Math.max(0.005, Math.min(r, w / 2 - 0.005, h / 2 - 0.005, d / 2 - 0.005));
  const key = [w, h, d, b].map((v) => v.toFixed(3)).join('|');
  let geo = softGeo.get(key);
  if (!geo) {
    const sw = w / 2 - b, sd = d / 2 - b;
    const shape = new THREE.Shape();
    shape.moveTo(-sw, -sd); shape.lineTo(sw, -sd); shape.lineTo(sw, sd); shape.lineTo(-sw, sd); shape.lineTo(-sw, -sd);
    geo = new THREE.ExtrudeGeometry(shape, { depth: Math.max(0.001, h - 2 * b), bevelEnabled: true, bevelThickness: b, bevelSize: b, bevelSegments: 3, curveSegments: 1 });
    geo.rotateX(-Math.PI / 2);
    geo.translate(0, b, 0);
    geo.computeVertexNormals();
    geo.userData.shared = true;
    softGeo.set(key, geo);
  }
  const m = new THREE.Mesh(geo, typeof material === 'object' ? material : mat(material));
  m.position.set(x, y, z);
  m.castShadow = cast; m.receiveShadow = receive;
  return m;
}

/** Коробка, стоящая на полу: y — низ, а не центр */
/** Имя демо-сотрудника на языке гостя: в английском офисе — Anna, в украинском — Ганна */
const DEMO_NAMES = {
  en: { 'Аня': 'Anna', 'Борис': 'Ben', 'Вика': 'Vicky', 'Олег': 'Oliver', 'Ира': 'Irene', 'Дима': 'Dan', 'Света': 'Sophie' },
  uk: { 'Аня': 'Ганна', 'Борис': 'Богдан', 'Вика': 'Віка', 'Олег': 'Олег', 'Ира': 'Ірина', 'Дима': 'Дмитро', 'Света': 'Світлана' },
};
export const demoName = (n) => ((typeof window !== 'undefined' && window.BlockoI18n && DEMO_NAMES[window.BlockoI18n.lang]) || {})[n] || n;
if (typeof window !== 'undefined') window.blockoDemoName = demoName;

export function block(w, h, d, material, x = 0, y = 0, z = 0, opts) {
  return box(w, h, d, material, x, y + h / 2, z, opts);
}

export function labelSprite(text, { size = 28, color = '#18181b', bg = 'rgba(255,255,255,0.92)', scale = 1 } = {}) {
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const font = `600 ${size}px Inter, system-ui, sans-serif`;
  ctx.font = font;
  const w = Math.ceil(ctx.measureText(text).width) + size;
  c.width = w; c.height = size * 1.7;
  ctx.font = font;
  ctx.fillStyle = bg;
  const r = size * 0.55;
  ctx.beginPath();
  ctx.roundRect(0, 0, c.width, c.height, r);
  ctx.fill();
  ctx.fillStyle = color;
  ctx.textBaseline = 'middle';
  ctx.fillText(text, size / 2, c.height / 2 + 1);
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  const s = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, depthWrite: false }));
  s.scale.set((c.width / 40) * scale, (c.height / 40) * scale, 1);
  s.renderOrder = 10;
  return s;
}

/** Табличка с текстом (плоскость), текст подгоняется по ширине */
export function textPlane(text, w, h, { bg = '#ffffff', color = '#18181b', px = 64, weight = 700, align = 'center' } = {}) {
  const c = document.createElement('canvas');
  c.width = Math.round(w * px); c.height = Math.round(h * px);
  const ctx = c.getContext('2d');
  if (bg) { ctx.fillStyle = bg; ctx.fillRect(0, 0, c.width, c.height); }
  let size = Math.round(c.height * 0.55);
  ctx.font = `${weight} ${size}px Inter, system-ui, sans-serif`;
  while (ctx.measureText(text).width > c.width * 0.9 && size > 10) { size -= 2; ctx.font = `${weight} ${size}px Inter, system-ui, sans-serif`; }
  ctx.fillStyle = color; ctx.textAlign = align; ctx.textBaseline = 'middle';
  ctx.fillText(text, align === 'left' ? c.width * 0.05 : c.width / 2, c.height / 2 + 2);
  const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace; tex.anisotropy = 4;
  return new THREE.Mesh(new THREE.PlaneGeometry(w, h), new THREE.MeshBasicMaterial({ map: tex, transparent: !bg }));
}

/** Освободить геометрию и картинки группы (материалы общие — их не трогаем, кроме обрезаемых) */
export function disposeGroup(g) {
  g.traverse((o) => {
    if (o.geometry && !o.geometry.userData.shared) o.geometry.dispose();
    const m = o.material;
    if (m && m.map && !m.userData.shared) m.map.dispose();
    if (m && m.clippingPlanes && m.clippingPlanes.length) m.dispose();
  });
}

/**
 * Рисованная текстура поверхности: трава, асфальт, плитка, мрамор, ковролин или дерево.
 * Рисуется один раз на холсте (без картинок с сервера) и повторяется по поверхности.
 * Мрамор, ковролин и дерево светлые: цвет им задаёт материал (texMat).
 */
const surfaces = new Map();
export function surfaceTex(kind, repeat = 1) {
  const key = `${kind}|${repeat}`;
  if (surfaces.has(key)) return surfaces.get(key);
  const N = kind === 'tiles' || kind === 'marble' || kind === 'wood' || kind === 'brick' || kind === 'concrete' ? 256 : 128;
  const c = document.createElement('canvas'); c.width = N; c.height = N;
  const ctx = c.getContext('2d');
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const base = { grass: '#8fcf8f', asphalt: '#46464d', tiles: '#d9d9de' }[kind] || '#ffffff';
  ctx.fillStyle = base; ctx.fillRect(0, 0, N, N);
  if (kind === 'grass') {
    for (let i = 0; i < 900; i++) {
      const l = rnd();
      ctx.fillStyle = l < 0.5 ? 'rgba(52,120,60,0.35)' : 'rgba(190,235,160,0.35)';
      ctx.fillRect(rnd() * N, rnd() * N, 1 + rnd() * 2, 2 + rnd() * 3);
    }
  } else if (kind === 'asphalt') {
    for (let i = 0; i < 1400; i++) { ctx.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.08)'; ctx.fillRect(rnd() * N, rnd() * N, 1 + rnd() * 1.5, 1 + rnd() * 1.5); }
  } else if (kind === 'tiles') {
    // плитки чуть разного тона и мягкие светлые швы вместо чёрной сетки
    const s = N / 4;
    for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) {
      const v = Math.round(206 + rnd() * 16);
      ctx.fillStyle = `rgb(${v},${v},${v + 4})`; ctx.fillRect(i * s, j * s, s, s);
    }
    for (let i = 0; i < 1600; i++) { ctx.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.04)' : 'rgba(255,255,255,0.06)'; ctx.fillRect(rnd() * N, rnd() * N, 2, 2); }
    ctx.fillStyle = 'rgba(150,150,160,0.55)';
    for (let i = 0; i < 4; i++) { ctx.fillRect(0, i * s, N, 2); ctx.fillRect(i * s, 0, 2, N); }
    ctx.fillStyle = 'rgba(255,255,255,0.35)';
    for (let i = 0; i < 4; i++) { ctx.fillRect(0, i * s + 2, N, 1); ctx.fillRect(i * s + 2, 0, 1, N); }
  } else if (kind === 'marble') {
    // светлый мрамор: мягкие пятна и тонкие прожилки
    for (let i = 0; i < 60; i++) {
      const g = ctx.createRadialGradient(rnd() * N, rnd() * N, 0, rnd() * N, rnd() * N, 20 + rnd() * 60);
      g.addColorStop(0, 'rgba(214,211,209,0.18)'); g.addColorStop(1, 'rgba(214,211,209,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, N, N);
    }
    ctx.lineCap = 'round';
    for (let v = 0; v < 7; v++) {
      ctx.strokeStyle = `rgba(160,155,150,${0.12 + rnd() * 0.15})`; ctx.lineWidth = 0.6 + rnd() * 1.2;
      let x = rnd() * N, y = rnd() * N;
      ctx.beginPath(); ctx.moveTo(x, y);
      for (let k = 0; k < 14; k++) { x += (rnd() - 0.3) * 30; y += (rnd() - 0.5) * 22; ctx.lineTo(x, y); }
      ctx.stroke();
    }
  } else if (kind === 'carpet') {
    for (let i = 0; i < 5000; i++) { ctx.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.09)' : 'rgba(255,255,255,0.1)'; ctx.fillRect(rnd() * N, rnd() * N, 1, 1); }
    ctx.fillStyle = 'rgba(0,0,0,0.035)';
    for (let i = 0; i < N; i += 4) ctx.fillRect(0, i, N, 1);
  } else if (kind === 'wood') {
    // волокна дерева вдоль доски
    ctx.fillStyle = '#f1e7da'; ctx.fillRect(0, 0, N, N);
    for (let y = 0; y < N; y += 1 + rnd() * 3) {
      ctx.fillStyle = `rgba(110,70,40,${0.04 + rnd() * 0.1})`;
      const wob = rnd() * 6;
      ctx.beginPath();
      for (let x = 0; x <= N; x += 16) ctx.lineTo(x, y + Math.sin(x / 40 + wob) * 2);
      for (let x = N; x >= 0; x -= 16) ctx.lineTo(x, y + 0.8 + Math.sin(x / 40 + wob) * 2);
      ctx.fill();
    }
  } else if (kind === 'brick') {
    // кирпич: ряды со сдвигом на полкирпича, светлые швы, у каждого кирпича свой тон
    ctx.fillStyle = '#e7e2dc'; ctx.fillRect(0, 0, N, N);
    const bh = N / 8, bw = N / 4;
    for (let r = 0; r < 8; r++) {
      const off = r % 2 ? bw / 2 : 0;
      for (let k = -1; k < 5; k++) {
        const v = Math.round(222 + rnd() * 33);
        ctx.fillStyle = `rgb(${v},${v - 8},${v - 14})`;
        ctx.fillRect(k * bw + off + 2, r * bh + 2, bw - 4, bh - 4);
      }
    }
    for (let i = 0; i < 1400; i++) { ctx.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.08)'; ctx.fillRect(rnd() * N, rnd() * N, 2, 2); }
  } else if (kind === 'concrete') {
    // бетон: мягкие пятна, мелкие поры и отверстия от опалубки
    for (let i = 0; i < 40; i++) {
      const g = ctx.createRadialGradient(rnd() * N, rnd() * N, 0, rnd() * N, rnd() * N, 30 + rnd() * 70);
      g.addColorStop(0, `rgba(120,120,125,${0.06 + rnd() * 0.06})`); g.addColorStop(1, 'rgba(120,120,125,0)');
      ctx.fillStyle = g; ctx.fillRect(0, 0, N, N);
    }
    for (let i = 0; i < 2500; i++) { ctx.fillStyle = rnd() < 0.6 ? 'rgba(0,0,0,0.07)' : 'rgba(255,255,255,0.1)'; ctx.fillRect(rnd() * N, rnd() * N, 1, 1); }
    ctx.fillStyle = 'rgba(0,0,0,0.12)';
    for (const [x, y] of [[0.25, 0.25], [0.75, 0.25], [0.25, 0.75], [0.75, 0.75]]) { ctx.beginPath(); ctx.arc(x * N, y * N, 3, 0, Math.PI * 2); ctx.fill(); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 8;
  t.repeat.set(repeat, repeat);
  surfaces.set(key, t);
  return t;
}

/** Общий материал с рисованной текстурой: не освобождается при перестройке комнат */
const texMats = new Map();
export function texMat(kind, repeat, color = 0xffffff, extra = {}) {
  const key = `${kind}|${repeat}|${color}|${JSON.stringify(extra)}`;
  if (!texMats.has(key)) {
    const m = new THREE.MeshStandardMaterial({ color, roughness: 0.85, metalness: 0.02, map: surfaceTex(kind, repeat), ...extra });
    m.userData.shared = true;
    texMats.set(key, m);
  }
  return texMats.get(key);
}
