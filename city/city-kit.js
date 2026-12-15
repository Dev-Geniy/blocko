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

/** Коробка, стоящая на полу: y — низ, а не центр */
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
 * Рисованная текстура поверхности: трава, асфальт или плитка тротуара.
 * Рисуется один раз на холсте (без картинок с сервера) и повторяется по поверхности.
 */
const surfaces = new Map();
export function surfaceTex(kind, repeat = 1) {
  const key = `${kind}|${repeat}`;
  if (surfaces.has(key)) return surfaces.get(key);
  const c = document.createElement('canvas'); c.width = 128; c.height = 128;
  const ctx = c.getContext('2d');
  let seed = 7;
  const rnd = () => { seed = (seed * 16807) % 2147483647; return (seed - 1) / 2147483646; };
  const base = { grass: '#8fcf8f', asphalt: '#46464d', tiles: '#d9d9de' }[kind] || '#cccccc';
  ctx.fillStyle = base; ctx.fillRect(0, 0, 128, 128);
  if (kind === 'grass') {
    for (let i = 0; i < 900; i++) {
      const l = rnd();
      ctx.fillStyle = l < 0.5 ? 'rgba(52,120,60,0.35)' : 'rgba(190,235,160,0.35)';
      ctx.fillRect(rnd() * 128, rnd() * 128, 1 + rnd() * 2, 2 + rnd() * 3);
    }
  } else if (kind === 'asphalt') {
    for (let i = 0; i < 1400; i++) { ctx.fillStyle = rnd() < 0.5 ? 'rgba(0,0,0,0.18)' : 'rgba(255,255,255,0.08)'; ctx.fillRect(rnd() * 128, rnd() * 128, 1 + rnd() * 1.5, 1 + rnd() * 1.5); }
  } else if (kind === 'tiles') {
    for (let i = 0; i < 500; i++) { ctx.fillStyle = 'rgba(0,0,0,0.05)'; ctx.fillRect(rnd() * 128, rnd() * 128, 2, 2); }
    ctx.fillStyle = 'rgba(113,113,122,0.45)';
    for (let i = 0; i < 4; i++) { ctx.fillRect(0, i * 32, 128, 2); ctx.fillRect(i * 32 + (i % 2) * 0, 0, 2, 128); }
  }
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.RepeatWrapping; t.anisotropy = 4;
  t.repeat.set(repeat, repeat);
  surfaces.set(key, t);
  return t;
}
