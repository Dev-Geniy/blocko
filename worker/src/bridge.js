// =====================================================================
// Мост Claude ↔ офлайн-доски. Офлайн-доска (local_…) живёт только на устройстве
// пользователя. Worker кладёт задание в users/{uid}/bridge_jobs/{id}, открытая доска
// (claude-bridge.js) выполняет его и пишет ответ, Worker забирает ответ и удаляет задание.
// Задания: snapshot — прислать доску, apply — применить операции.
// =====================================================================
import { ApiError } from './firestore.js';
import { randomHex } from './oauth.js';

export const BRIDGE = { fresh: 150 * 1000, timeout: 15 * 1000, ttl: 60 * 1000, step: 250 };
const err = (code, message) => new ApiError(code, message);
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const NOT_OPEN = 'Офлайн-доска сейчас не открыта. Откройте её в Blocko на устройстве, где она хранится, и включите на доске переключатель «Claude».';

/** Офлайн-доски, открытые сейчас с включённым мостом */
export async function liveLocalBoards(db, uid, now = Date.now()) {
  const rows = await db.listDocs(`users/${uid}/bridge_boards`, 50);
  return rows.filter((r) => r.id.startsWith('local_') && Number(r.data.lastSeen) > now - BRIDGE.fresh)
    .map((r) => ({ id: r.id, title: r.data.title || 'Офлайн-доска', device: r.data.device || null }));
}

/** Задание открытой доске и ожидание ответа */
export async function runJob(db, uid, boardId, kind, payload, opts = {}) {
  const o = { ...BRIDGE, ...opts };
  const live = await db.get(`users/${uid}/bridge_boards/${boardId}`);
  if (!live || !(Number(live.lastSeen) > Date.now() - o.fresh)) throw err('failed-precondition', NOT_OPEN);
  const path = `users/${uid}/bridge_jobs/${randomHex(16)}`;
  const now = Date.now();
  await db.set(path, { boardId, kind, payload: JSON.stringify(payload === undefined ? null : payload), status: 'pending', createdAt: now, expiresAt: now + o.ttl });
  const until = now + o.timeout;
  let wait = o.step;
  try {
    while (Date.now() < until) {
      await sleep(wait);
      wait = Math.min(wait + o.step, 1000);
      const job = await db.get(path);
      if (!job) throw err('failed-precondition', 'Задание для офлайн-доски пропало. Попробуйте ещё раз.');
      if (job.status === 'done') {
        try { return JSON.parse(job.result || 'null'); } catch (e) { throw err('failed-precondition', 'Офлайн-доска прислала некорректный ответ.'); }
      }
      if (job.status === 'error') throw err('failed-precondition', `Офлайн-доска: ${String(job.error || 'ошибка').slice(0, 300)}`);
    }
    throw err('failed-precondition', `Офлайн-доска не ответила за ${Math.round(o.timeout / 1000)} секунд. ${NOT_OPEN}`);
  } finally {
    await db.delete(path).catch(() => {});
  }
}

// ---------- «База» над снимком офлайн-доски ----------
const clone = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
function plain(v) {
  if (v && v.__fv === 'serverTimestamp') return Date.now();
  if (v && v.__fv) throw err('invalid-argument', 'Операция не поддерживается для офлайн-доски.');
  if (v instanceof Date) return v.toISOString();
  if (Array.isArray(v)) return v.map(plain);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, plain(x)]));
  return v;
}

/**
 * Тот же интерфейс, что у FirestoreRest, для путей boards/{id} и boards/{id}/cards/{cardId}.
 * Чтения — из снимка, записи копятся в ops и уходят на устройство одним заданием apply.
 */
export class LocalStore {
  constructor(boardId, snapshot) {
    if (!snapshot || typeof snapshot !== 'object' || !snapshot.board) throw err('failed-precondition', 'Офлайн-доска прислала пустой снимок.');
    this.boardId = boardId;
    this.boardDoc = clone(snapshot.board);
    this.cards = new Map((snapshot.cards || []).map((c) => [String(c.id), clone(c)]));
    this.ops = [];
  }
  parse(path) {
    const base = `boards/${this.boardId}`;
    if (path === base) return { kind: 'board' };
    if (path === `${base}/cards`) return { kind: 'cards' };
    const m = path.startsWith(`${base}/cards/`) ? path.slice(base.length + 7) : null;
    if (m && !m.includes('/')) return { kind: 'card', id: m };
    if (path.startsWith(`${base}/activity/`)) return { kind: 'ignore' };
    throw err('invalid-argument', 'Для офлайн-доски это действие недоступно.');
  }
  board() { return clone(this.boardDoc); }
  async get(path) {
    const p = this.parse(path);
    if (p.kind === 'board') return this.board();
    if (p.kind === 'card') { const c = this.cards.get(p.id); return c ? clone(c) : null; }
    return null;
  }
  async listDocs(path) {
    if (this.parse(path).kind !== 'cards') return [];
    return [...this.cards.values()].map((c) => ({ id: String(c.id), data: clone(c) }));
  }
  write(path, data, create) {
    const p = this.parse(path);
    const fields = plain(data);
    if (p.kind === 'ignore') return;
    if (p.kind === 'board') { Object.assign(this.boardDoc, fields); this.ops.push({ op: 'board', fields }); return; }
    if (p.kind !== 'card') throw err('invalid-argument', 'Для офлайн-доски это действие недоступно.');
    const cur = this.cards.get(p.id);
    if (!create && !cur) throw err('not-found', 'Карточка не найдена.');
    this.cards.set(p.id, create ? { id: p.id, ...fields } : { ...cur, ...fields });
    this.ops.push({ op: 'card', id: p.id, fields, create: !!create });
  }
  async set(path, data) { this.write(path, data, true); }
  async update(path, data) { this.write(path, data, false); }
  async updateMany(list) { for (const { path, data } of list) this.write(path, data, false); }
  async delete() { throw err('invalid-argument', 'Удалять нельзя.'); }
  async runTransaction(fn) {
    return fn({ get: (p) => this.get(p), update: (p, d) => this.write(p, d, false), set: (p, d) => this.write(p, d, true), delete: () => this.delete() });
  }
}

/** Снимок офлайн-доски через мост → LocalStore */
export async function openLocal(db, uid, boardId, opts) {
  const snap = await runJob(db, uid, boardId, 'snapshot', null, opts);
  return new LocalStore(boardId, snap);
}

/** Отправить накопленные изменения на устройство */
export async function flushLocal(db, uid, store, opts) {
  if (!store.ops.length) return;
  const res = await runJob(db, uid, store.boardId, 'apply', { ops: store.ops }, opts);
  if (!res || res.ok !== true) throw err('failed-precondition', 'Офлайн-доска не подтвердила изменения.');
  store.ops = [];
}
