// =====================================================================
// Файлы Blocko: загрузка с учётом хранилища команды и раздача.
// Хранилище — Cloudflare R2 (привязка FILES в wrangler.toml). Пока R2 не включён,
// картинки уходят на imgbb через сервер, а остальные файлы сайт кладёт в базу сам
// (ответ storage_unavailable), как раньше.
// =====================================================================
import { ApiError, FV } from './firestore.js';
import { PLANS, limitsFor, enforceEnabled, refreshBilling } from './billing.js';
import { requireBoardReader } from './handlers.js';

const MB = 1024 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const FILE_ID_RE = /^[A-Za-z0-9_-]{16,64}$/;
const err = (code, message) => { const e = new ApiError(code, message); e.expose = true; return e; };

// Что можно загрузить: доступ к доске и максимальный размер одного файла
export const KINDS = {
  cover: { access: 'write', imageOnly: true, max: 16 * MB },
  background: { access: 'write', imageOnly: true, max: 16 * MB },
  'chat-image': { access: 'read', imageOnly: true, max: 16 * MB },
  'chat-file': { access: 'read', imageOnly: false, max: 25 * MB },
  avatar: { access: 'none', imageOnly: true, max: 5 * MB },
  // Офлайн-доски и личные сообщения: картинка не относится к команде и не считается
  personal: { access: 'none', imageOnly: true, max: 16 * MB },
};

const SAFE_INLINE = /^(image\/(png|jpe?g|gif|webp|avif)|audio\/[a-z0-9.+-]+|video\/(mp4|webm)|application\/pdf)$/i;

function randomId() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  let s = '';
  for (const b of bytes) s += String.fromCharCode(b);
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

const cleanName = (name) => String(name || 'file').replace(/[\u0000-\u001f\\/"<>|:*?]+/g, '_').slice(0, 120) || 'file';

async function requireWriter(db, boardId, uid) {
  const board = await requireBoardReader(db, boardId, uid);
  const role = board.owner === uid ? 'owner' : ((board.users || {})[uid] || {}).role;
  if (!(role === 'owner' || role === 'editor')) throw err('permission-denied', 'Загружать файлы в проект может владелец или редактор.');
  return board;
}

async function uploadToImgbb(file, env, fetchImpl) {
  const key = env.IMGBB_KEY;
  if (!key) return null;
  const fd = new FormData();
  fd.append('image', file, cleanName(file.name));
  const res = await fetchImpl(`https://api.imgbb.com/1/upload?key=${encodeURIComponent(key)}`, { method: 'POST', body: fd });
  const j = await res.json().catch(() => null);
  if (!j || !j.success || !j.data || !j.data.url) throw err('unavailable', 'Не удалось загрузить картинку. Попробуйте ещё раз.');
  return { url: j.data.url, thumb: (j.data.thumb && j.data.thumb.url) || j.data.display_url || j.data.url, store: 'imgbb' };
}

/**
 * POST /upload (multipart): file, kind, boardId. Возвращает { url, thumb, id, bytes, store, storage }.
 * ctx: { uid, token, db, env, fetch, origin (адрес воркера) }
 */
export async function uploadFile(form, ctx) {
  const { uid, db, env } = ctx;
  const fetchImpl = ctx.fetch || ((...a) => fetch(...a));
  const kind = String(form.get('kind') || '');
  const rule = KINDS[kind];
  if (!rule) throw err('invalid-argument', 'Неизвестный тип загрузки.');
  const file = form.get('file');
  if (!file || typeof file === 'string' || typeof file.arrayBuffer !== 'function') throw err('invalid-argument', 'Файл не передан.');
  const size = Number(file.size) || 0;
  if (!size) throw err('invalid-argument', 'Пустой файл.');
  const type = String(file.type || 'application/octet-stream').toLowerCase().slice(0, 100);
  if (rule.imageOnly && !/^image\//.test(type)) throw err('invalid-argument', 'Нужна картинка.');
  if (size > rule.max) throw err('invalid-argument', `Файл больше ${Math.round(rule.max / MB)} МБ.`);

  // Чей это расход: владелец доски (для аватара — сам пользователь, не считается)
  let ownerUid = null;
  let boardId = null;
  if (rule.access !== 'none') {
    boardId = String(form.get('boardId') || '');
    if (!ID_RE.test(boardId)) throw err('invalid-argument', 'Некорректный boardId.');
    const board = rule.access === 'write' ? await requireWriter(db, boardId, uid) : await requireBoardReader(db, boardId, uid);
    ownerUid = board.owner;
  }

  let storage = null;
  if (ownerUid) {
    let rec = await db.get(`billing/${ownerUid}`).catch(() => null);
    if (!rec || rec.storageUsed === undefined) rec = (await refreshBilling(db, env, ownerUid)).record;
    const lim = limitsFor(rec);
    const used = Number(rec.storageUsed) || 0;
    const enforce = await enforceEnabled(db, env);
    if (used + size > lim.storageLimit && enforce) {
      const e = err('resource-exhausted', 'storage_full');
      throw e;
    }
    storage = { used: used + size, limit: lim.storageLimit, over: used + size > lim.storageLimit };
  }

  const id = randomId();
  let stored;
  if (env.FILES && typeof env.FILES.put === 'function') {
    await env.FILES.put(`f/${id}`, await file.arrayBuffer(), {
      httpMetadata: { contentType: type },
      customMetadata: { name: cleanName(file.name), owner: ownerUid || uid, uploader: uid },
    });
    const url = `${ctx.origin}/f/${id}`;
    stored = { url, thumb: url, store: 'r2' };
  } else if (/^image\//.test(type)) {
    stored = await uploadToImgbb(file, env, fetchImpl);
  }
  if (!stored) throw err('failed-precondition', 'storage_unavailable');

  await db.set(`files/${id}`, {
    owner: ownerUid || uid, uploader: uid, boardId, kind, bytes: size, type, name: cleanName(file.name),
    url: stored.url, store: stored.store, counted: !!ownerUid, createdAt: Date.now(),
  });
  if (ownerUid) await db.set(`billing/${ownerUid}`, { storageUsed: FV.increment(size), fileBytes: FV.increment(size) }, { merge: true });
  return { id, bytes: size, url: stored.url, thumb: stored.thumb, store: stored.store, storage };
}

/** GET /f/<id> — раздача файла из R2. Неопасные типы показываем, остальное — только скачивание */
export async function serveFile(id, env) {
  if (!FILE_ID_RE.test(id) || !env.FILES || typeof env.FILES.get !== 'function') return new Response('Not found', { status: 404 });
  const obj = await env.FILES.get(`f/${id}`);
  if (!obj) return new Response('Not found', { status: 404 });
  const type = (obj.httpMetadata && obj.httpMetadata.contentType) || 'application/octet-stream';
  const name = (obj.customMetadata && obj.customMetadata.name) || 'file';
  const inline = SAFE_INLINE.test(type);
  const headers = {
    'Content-Type': inline ? type : 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(name)}`,
    'Cache-Control': 'public, max-age=31536000, immutable',
    'X-Content-Type-Options': 'nosniff',
    'Content-Security-Policy': "default-src 'none'; img-src 'self'; media-src 'self'; sandbox",
    'Access-Control-Allow-Origin': '*',
    'Cross-Origin-Resource-Policy': 'cross-origin',
  };
  if (obj.size !== undefined) headers['Content-Length'] = String(obj.size);
  return new Response(obj.body, { status: 200, headers });
}

export { PLANS };
