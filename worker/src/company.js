// =====================================================================
// Профиль компании: страница-визитка проекта из блоков конструктора.
// company_profiles/{boardId} — черновик владельца (пишет только сервер, после проверки и очистки).
// public_profiles/{publicId} — публичная копия: блоки, обезличенная статистика (только числа),
//   команда (если есть блок «Команда») и ссылка на доску (только если владелец добавил этот блок).
// access_requests/{boardId}_{uid} — заявки гостей на просмотр доски (одобряет владелец).
// =====================================================================
import { ApiError, FV } from './firestore.js';
import { requireBoardReader } from './handlers.js';
import { randomHex } from './oauth.js';

const err = (code, message) => { const e = new ApiError(code, message); e.expose = true; return e; };
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const PUBLIC_RE = /^[a-f0-9]{24}$/;
const DAY = 86400000;
const DONE_RE = /готов|done|заверш|выполн|closed|закрыт/i;

export const THEMES = ['modern', 'classic', 'glass', 'minimal'];
export const ACCENTS = ['blue', 'violet', 'emerald', 'orange', 'rose', 'slate'];
const HEX_RE = /^#[0-9a-f]{6}$/i;
// Оформление страницы: фон, карточки, скругление, шрифт заголовков, анимации
export const STYLE = { bg: ['glow', 'mesh', 'grid', 'plain'], cards: ['solid', 'glass', 'outline', 'elevated'], radius: ['soft', 'round', 'sharp'], font: ['sans', 'serif'], motion: ['on', 'off'] };
export const SERVICE_ICONS = ['sparkles', 'code', 'palette', 'megaphone', 'trending-up', 'search', 'shopping-cart', 'smartphone', 'camera', 'pen-tool', 'bot', 'settings', 'headphones', 'shield-check', 'rocket', 'briefcase'];
export const KPI_KEYS = ['total', 'done', 'inProgress', 'rate', 'members', 'activeDays', 'created30', 'done30'];
export const SOCIALS = ['telegram', 'instagram', 'linkedin', 'facebook', 'youtube', 'tiktok', 'x', 'behance', 'dribbble', 'github', 'whatsapp', 'website'];
const MAX_BLOCKS = 30;

// Поля каждого типа блока: [имя, максимум символов]; url — только https
const SCHEMA = {
  hero: { text: [['name', 80], ['tagline', 160], ['location', 80], ['cta', 40]], url: ['logo', 'cover'], pick: { layout: ['split', 'center', 'overlay'] }, one: true },
  services: { text: [['title', 80]] },
  about: { text: [['title', 80], ['text', 3000]] },
  text: { text: [['title', 80], ['text', 3000]] },
  kpis: { text: [['title', 80]] },
  chart: { text: [['title', 80]], pick: { kind: ['weekly', 'stages'] } },
  heatmap: { text: [['title', 80]], pick: { weeks: ['26', '53'] } },
  team: { text: [['title', 80]], flag: ['hideNames', 'hideRoles'] },
  portfolio: { text: [['title', 80]] },
  contacts: { text: [['title', 80], ['email', 120], ['phone', 40], ['address', 200]], url: ['site'] },
  socials: { text: [['title', 80]] },
  access: { text: [['title', 80], ['text', 400], ['button', 40]], one: true },
  boardlink: { text: [['title', 80], ['text', 400]], one: true },
};
export const BLOCK_TYPES = Object.keys(SCHEMA);

const str = (v, max) => (typeof v === 'string' ? v.replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/g, '').trim().slice(0, max) : '');
export function httpsUrl(v) {
  if (typeof v !== 'string' || !v || v.length > 2000) return '';
  try { const u = new URL(v.trim()); return u.protocol === 'https:' ? u.href : ''; } catch (e) { return ''; }
}
const EMAIL_RE = /^[^\s@<>"']{1,64}@[^\s@<>"']{1,190}\.[a-z]{2,24}$/i;

/** Очистка блоков: только известные типы и поля, обрезка длины, https-ссылки */
export function cleanBlocks(input) {
  if (!Array.isArray(input)) throw err('invalid-argument', 'Блоки профиля переданы неверно.');
  const out = [];
  const seen = new Set();
  for (const raw of input.slice(0, MAX_BLOCKS)) {
    if (!raw || typeof raw !== 'object') continue;
    const type = String(raw.type || '');
    const s = SCHEMA[type];
    if (!s) continue;
    if (s.one && out.some((b) => b.type === type)) continue;
    let id = String(raw.id || '');
    if (!/^[a-z0-9_-]{2,40}$/i.test(id) || seen.has(id)) id = `${type}_${randomHex(4)}`;
    seen.add(id);
    const src = raw.data && typeof raw.data === 'object' ? raw.data : {};
    const data = {};
    for (const [k, max] of s.text || []) { const v = str(src[k], max); if (v) data[k] = v; }
    for (const k of s.url || []) { const v = httpsUrl(src[k]); if (v) data[k] = v; }
    for (const k of s.flag || []) if (src[k] === true) data[k] = true;
    if (src.hl === true && type !== 'hero') data.hl = true; // выделенный (акцентный) блок
    for (const [k, allowed] of Object.entries(s.pick || {})) { const v = String(src[k] || ''); data[k] = allowed.includes(v) ? v : allowed[0]; }
    if (type === 'contacts' && data.email && !EMAIL_RE.test(data.email)) delete data.email;
    if (type === 'contacts' && data.phone) data.phone = data.phone.replace(/[^\d+()\-\s]/g, '').slice(0, 40);
    if (type === 'kpis') {
      const items = Array.isArray(src.items) ? src.items.filter((k) => KPI_KEYS.includes(k)) : [];
      data.items = [...new Set(items)].slice(0, 8);
      if (!data.items.length) data.items = ['total', 'done', 'rate', 'members'];
    }
    if (type === 'portfolio') {
      data.items = (Array.isArray(src.items) ? src.items : []).slice(0, 12).map((it) => ({
        title: str(it && it.title, 80), text: str(it && it.text, 300), image: httpsUrl(it && it.image), url: httpsUrl(it && it.url),
      })).filter((it) => it.title || it.image);
    }
    if (type === 'services') {
      data.items = (Array.isArray(src.items) ? src.items : []).slice(0, 12).map((it) => ({
        icon: SERVICE_ICONS.includes(it && it.icon) ? it.icon : 'sparkles', title: str(it && it.title, 80), text: str(it && it.text, 300), price: str(it && it.price, 40),
      })).filter((it) => it.title);
    }
    if (type === 'socials') {
      data.items = (Array.isArray(src.items) ? src.items : []).slice(0, 12).map((it) => ({
        kind: SOCIALS.includes(it && it.kind) ? it.kind : 'website', url: httpsUrl(it && it.url),
      })).filter((it) => it.url);
    }
    const w = type === 'hero' ? 'full' : (raw.w === 'half' ? 'half' : 'full');
    out.push({ id, type, w, data });
  }
  // Шапка всегда первая
  out.sort((a, b) => (a.type === 'hero' ? -1 : b.type === 'hero' ? 1 : 0));
  return out;
}

// ---------- статистика (только числа, без названий и текстов) ----------
const toMs = (v) => {
  if (!v) return 0;
  if (typeof v === 'number') return v < 1e11 ? v * 1000 : v;
  if (v instanceof Date) return v.getTime();
  if (typeof v === 'object' && 'seconds' in v) return Number(v.seconds) * 1000;
  const t = Date.parse(v); return Number.isNaN(t) ? 0 : t;
};
const idTime = (id, now) => { const m = /(\d{13})/.exec(String(id || '')); const t = m ? Number(m[1]) : 0; return t > 1.4e12 && t < now + DAY ? t : 0; };
const ymd = (ms) => new Date(ms).toISOString().slice(0, 10);

export function computeStats(board, cards, now = Date.now()) {
  const cols = (board.columns || []).map((c) => ({ id: String(c.id), name: String(c.name || ''), space: c.spaceId || 'default' }));
  const lastBySpace = {};
  const countBySpace = {};
  cols.forEach((c) => { lastBySpace[c.space] = c.id; countBySpace[c.space] = (countBySpace[c.space] || 0) + 1; });
  const firstBySpace = {};
  cols.forEach((c) => { if (!firstBySpace[c.space]) firstBySpace[c.space] = c.id; });
  const doneCols = new Set(cols.filter((c) => (lastBySpace[c.space] === c.id && countBySpace[c.space] > 1) || DONE_RE.test(c.name)).map((c) => c.id));
  const firstCols = new Set(cols.filter((c) => firstBySpace[c.space] === c.id && !doneCols.has(c.id)).map((c) => c.id));

  const active = cards.filter((c) => c && !c.archived);
  let done = 0, fresh = 0, created30 = 0, done30 = 0;
  const heat = {};
  const weeksCreated = new Array(12).fill(0), weeksDone = new Array(12).fill(0);
  const weekIdx = (t) => { const w = Math.floor((now - t) / (7 * DAY)); return w >= 0 && w < 12 ? 11 - w : -1; };
  let first = 0;
  const yearAgo = now - 371 * DAY;
  for (const c of cards) {
    if (!c) continue;
    const created = toMs(c.createdAt) || idTime(c.id, now);
    const updated = toMs(c.updatedAt);
    const isDone = !c.archived && doneCols.has(String(c.columnId));
    if (!c.archived) {
      if (isDone) done++; else if (firstCols.has(String(c.columnId))) fresh++;
    }
    if (created) {
      if (!first || created < first) first = created;
      if (created >= now - 30 * DAY) created30++;
      const wi = weekIdx(created); if (wi >= 0) weeksCreated[wi]++;
    }
    if (isDone && updated) {
      if (updated >= now - 30 * DAY) done30++;
      const wi = weekIdx(updated); if (wi >= 0) weeksDone[wi]++;
    }
    const events = [];
    if (created) events.push(created);
    if (updated && (!created || ymd(updated) !== ymd(created))) events.push(updated);
    (Array.isArray(c.checklist) ? c.checklist : []).slice(0, 50).forEach((i) => { const t = idTime(i && i.id, now); if (t && t !== created) events.push(t); });
    for (const t of events) if (t >= yearAgo && t <= now + DAY) { const k = ymd(t); heat[k] = (heat[k] || 0) + 1; }
  }
  const total = active.length;
  const members = (board.members || []).length;
  const editors = Object.values(board.users || {}).filter((u) => u && u.role !== 'viewer').length;
  const days = Object.keys(heat).sort();
  let best = 0, run = 0, prev = null;
  for (const d of days) { const t = Date.parse(d); run = prev !== null && t - prev === DAY ? run + 1 : 1; best = Math.max(best, run); prev = t; }
  return {
    total, done, inProgress: Math.max(0, total - done - fresh), fresh,
    rate: total ? Math.round((done / total) * 100) : 0,
    members, editors, activeDays: days.length, bestStreak: best,
    created30, done30, weeksCreated, weeksDone, heat, since: first || null, at: now,
  };
}

function teamOf(board) {
  const users = board.users || {};
  const order = { owner: 0, editor: 1, viewer: 2 };
  return (board.members || []).filter((id) => users[id]).map((id) => {
    const u = users[id];
    const role = id === board.owner ? 'owner' : (u.role === 'viewer' ? 'viewer' : 'editor');
    return { name: str(u.name, 80) || 'Участник', avatar: httpsUrl(u.customAvatar) || httpsUrl(u.avatar) || '', role };
  }).filter((m) => m.role !== 'viewer').sort((a, b) => order[a.role] - order[b.role]).slice(0, 40);
}

async function loadCards(db, boardId) {
  const list = await db.listDocs(`boards/${boardId}/cards`, 3000);
  return list.map((d) => ({ id: d.id, ...d.data }));
}

// ---------- помощники доступа ----------
async function ownerBoard(db, boardIdRaw, uid) {
  const boardId = String(boardIdRaw || '');
  if (!ID_RE.test(boardId)) throw err('invalid-argument', 'Не указан проект.');
  if (boardId.startsWith('local_')) throw err('failed-precondition', 'Профиль компании доступен для облачных проектов.');
  const board = await requireBoardReader(db, boardId, uid);
  if (board.owner !== uid) throw err('permission-denied', 'Профилем компании управляет владелец проекта.');
  return { boardId, board };
}

const siteUrl = (env) => String((env && env.SITE_URL) || 'https://blocko.cloud').replace(/\/+$/, '');
export const publicUrlFor = (env, publicId) => `${siteUrl(env)}/company.html?p=${publicId}`;

function defaults(board) {
  const look = board.look || {};
  return { name: str(board.title, 80) || 'Компания', company: str(board.company, 80), logo: httpsUrl(look.logo), cover: httpsUrl(look.bg) };
}

/** Собрать и записать публичную копию */
export async function buildPublic(db, env, boardId, board, profile, now = Date.now()) {
  const blocks = profile.blocks || [];
  const cards = await loadCards(db, boardId);
  const stats = computeStats(board, cards, now);
  const doc = {
    boardOwner: board.owner, theme: profile.theme, accent: profile.accent, style: cleanStyle(profile.style),
    blocks: blocks.map((b) => (b.type === 'boardlink' ? { ...b, data: { ...b.data, joinUrl: `${siteUrl(env)}/?join=${encodeURIComponent(boardId)}&r=viewer` } } : b)),
    stats, defaults: defaults(board), updatedAt: now, statsAt: now,
  };
  if (blocks.some((b) => b.type === 'team')) doc.team = teamOf(board);
  if (blocks.some((b) => b.type === 'access')) doc.boardId = boardId; // для заявки на доступ
  await db.set(`public_profiles/${profile.publicId}`, doc);
  return doc;
}

export function cleanStyle(v) {
  const src = v && typeof v === 'object' ? v : {};
  const out = {};
  for (const [k, allowed] of Object.entries(STYLE)) out[k] = allowed.includes(src[k]) ? src[k] : allowed[0];
  return out;
}

function cleanProfile(p) {
  const src = p && typeof p === 'object' ? p : {};
  return {
    theme: THEMES.includes(src.theme) ? src.theme : 'modern',
    accent: ACCENTS.includes(src.accent) || HEX_RE.test(String(src.accent || '')) ? String(src.accent).toLowerCase() : 'blue',
    style: cleanStyle(src.style),
    blocks: cleanBlocks(src.blocks || []),
  };
}

// ---------- операции сайта ----------
async function getCompanyProfile(ctx) {
  const { uid, db, data, env } = ctx;
  const { boardId, board } = await ownerBoard(db, data.boardId, uid);
  const [profile, cards, reqs] = await Promise.all([
    db.get(`company_profiles/${boardId}`),
    loadCards(db, boardId),
    db.queryEq('access_requests', 'boardId', boardId, 100),
  ]);
  return {
    profile: profile ? { theme: profile.theme, accent: profile.accent, style: cleanStyle(profile.style), blocks: profile.blocks || [], public: !!profile.public, updatedAt: profile.updatedAt || null } : null,
    publicUrl: profile && profile.public && profile.publicId ? publicUrlFor(env, profile.publicId) : null,
    stats: computeStats(board, cards),
    team: teamOf(board),
    defaults: defaults(board),
    joinUrl: `${siteUrl(env)}/?join=${encodeURIComponent(boardId)}&r=viewer`,
    requests: reqs.map((r) => r.data).filter((r) => r.status === 'pending').sort((a, b) => b.createdAt - a.createdAt)
      .map((r) => ({ uid: r.uid, name: r.name, email: r.email, avatar: r.avatar, message: r.message, createdAt: r.createdAt })),
  };
}

async function saveCompanyProfile(ctx) {
  const { uid, db, data, env } = ctx;
  const { boardId, board } = await ownerBoard(db, data.boardId, uid);
  const clean = cleanProfile(data.profile);
  const prev = (await db.get(`company_profiles/${boardId}`)) || {};
  const rec = { ...clean, owner: uid, boardId, public: !!prev.public, publicId: prev.publicId || null, updatedAt: Date.now() };
  await db.set(`company_profiles/${boardId}`, rec);
  if (rec.public && rec.publicId) await buildPublic(db, env, boardId, board, rec);
  return { ok: true, blocks: clean.blocks, style: clean.style, accent: clean.accent, theme: clean.theme, publicUrl: rec.public ? publicUrlFor(env, rec.publicId) : null };
}

async function setCompanyProfilePublic(ctx) {
  const { uid, db, data, env } = ctx;
  const { boardId, board } = await ownerBoard(db, data.boardId, uid);
  const prev = await db.get(`company_profiles/${boardId}`);
  if (!prev || !Array.isArray(prev.blocks) || !prev.blocks.length) throw err('failed-precondition', 'Сначала соберите и сохраните профиль.');
  if (data.public === true) {
    const publicId = prev.publicId || randomHex(12);
    const rec = { ...prev, public: true, publicId, updatedAt: Date.now() };
    await db.update(`company_profiles/${boardId}`, { public: true, publicId, updatedAt: rec.updatedAt });
    await buildPublic(db, env, boardId, board, rec);
    return { public: true, url: publicUrlFor(env, publicId) };
  }
  await db.update(`company_profiles/${boardId}`, { public: false, updatedAt: Date.now() });
  if (prev.publicId) await db.delete(`public_profiles/${prev.publicId}`).catch(() => {});
  return { public: false };
}

async function requestProfileAccess(ctx) {
  const { uid, db, data, token } = ctx;
  const publicId = String(data.publicId || '');
  if (!PUBLIC_RE.test(publicId)) throw err('invalid-argument', 'Ссылка на профиль неверна.');
  const pub = await db.get(`public_profiles/${publicId}`);
  if (!pub || !pub.boardId || !(pub.blocks || []).some((b) => b.type === 'access')) throw err('not-found', 'Компания не принимает заявки на просмотр.');
  const boardId = pub.boardId;
  const board = await db.get(`boards/${boardId}`);
  if (!board) throw err('not-found', 'Проект не найден.');
  if (board.owner === uid || (board.members || []).includes(uid)) return { status: 'member', boardId };
  const path = `access_requests/${boardId}_${uid}`;
  const prev = await db.get(path);
  if (prev && prev.status === 'pending') return { status: 'pending' };
  if (prev && prev.status === 'declined' && Date.now() - (prev.decidedAt || 0) < DAY) throw err('resource-exhausted', 'Заявку недавно отклонили. Попробуйте завтра или свяжитесь с компанией.');
  const me = (await db.get(`users/${uid}`)) || {};
  await db.set(path, {
    boardId, uid, status: 'pending', createdAt: Date.now(),
    name: str(me.name || token.name, 80) || 'Гость', email: str(me.email || token.email, 120) || '',
    avatar: httpsUrl(me.customAvatar) || httpsUrl(me.avatar || token.picture) || '',
    message: str(data.message, 400),
  });
  return { status: 'pending' };
}

async function decideProfileAccess(ctx) {
  const { uid, db, data } = ctx;
  const { boardId } = await ownerBoard(db, data.boardId, uid);
  const guest = String(data.uid || '');
  if (!ID_RE.test(guest)) throw err('invalid-argument', 'Не указан пользователь.');
  const path = `access_requests/${boardId}_${guest}`;
  const req = await db.get(path);
  if (!req || req.status !== 'pending') throw err('not-found', 'Заявка не найдена или уже рассмотрена.');
  if (data.approve === true) {
    const me = (await db.get(`users/${guest}`)) || {};
    await db.runTransaction(async (tx) => {
      const fresh = await tx.get(`boards/${boardId}`);
      if (!fresh) throw err('not-found', 'Проект не найден.');
      if ((fresh.members || []).includes(guest)) return;
      tx.update(`boards/${boardId}`, {
        members: FV.arrayUnion(guest),
        [`users.${guest}`]: { name: str(me.name || req.name, 80) || 'Гость', avatar: me.avatar || req.avatar || null, customAvatar: me.customAvatar || null, role: 'viewer' },
      });
    });
  }
  await db.update(path, { status: data.approve === true ? 'approved' : 'declined', decidedAt: Date.now() });
  return { ok: true, status: data.approve === true ? 'approved' : 'declined' };
}

/** Удаление проекта: убрать профиль, публичную копию и заявки */
export async function dropCompanyProfile(db, boardId) {
  const prev = await db.get(`company_profiles/${boardId}`).catch(() => null);
  if (prev && prev.publicId) await db.delete(`public_profiles/${prev.publicId}`).catch(() => {});
  if (prev) await db.delete(`company_profiles/${boardId}`).catch(() => {});
  const reqs = await db.queryEq('access_requests', 'boardId', boardId, 300).catch(() => []);
  for (const r of reqs) await db.delete(`access_requests/${r.id}`).catch(() => {});
}

/** Раз в сутки: свежая статистика для публичных профилей */
export async function refreshPublicProfiles(db, env, now = Date.now(), limit = 40) {
  const list = await db.listDocs('company_profiles', 500);
  let n = 0;
  for (const { id, data } of list) {
    if (n >= limit) break;
    if (!data.public || !data.publicId) continue;
    const board = await db.get(`boards/${id}`);
    if (!board) continue;
    try { await buildPublic(db, env, id, board, data, now); n++; } catch (e) { console.error('[company]', id, e && e.message); }
  }
  return n;
}

export const COMPANY_HANDLERS = { getCompanyProfile, saveCompanyProfile, setCompanyProfilePublic, requestProfileAccess, decideProfileAccess };
