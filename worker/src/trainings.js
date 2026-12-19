// =====================================================================
// Обучения на доске: интерактивные HTML-страницы, которые создаёт Claude
// на основе задач, целей и обязанностей из проекта.
//
// boards/{boardId}/trainings/{id}: title, summary, points[], audience, format, html,
//   authorId, authorName, likes[], public, publicId, createdAt, updatedAt
// Кто видит: владелец — все; автор — свои; участник — назначенное владельцем
//   (users.{uid}.training) и публичные. Публичная копия: public_trainings/{publicId}
//   (только чтение, без доступа к доске).
// Создают владелец и редакторы; меняют автор (свои) и владелец (все).
// =====================================================================
import { ApiError, FV } from './firestore.js';
import { requireBoardReader } from './handlers.js';
import { randomHex } from './oauth.js';

const err = (code, message) => new ApiError(code, message);
const ID_RE = /^[A-Za-z0-9_-]{1,128}$/;
export const MAX_HTML = 600000;
const FORMATS = ['guide', 'course', 'script', 'checklist'];

function str(v, what, max, required = false) {
  if (v === undefined || v === null) {
    if (required) throw err('invalid-argument', `Укажите ${what}.`);
    return undefined;
  }
  const s = String(v).trim();
  if (required && !s) throw err('invalid-argument', `Укажите ${what}.`);
  if (s.length > max) throw err('invalid-argument', `${what}: не длиннее ${max} символов.`);
  return s;
}

function points(v) {
  if (v === undefined || v === null) return undefined;
  if (!Array.isArray(v) || v.length > 6) throw err('invalid-argument', 'points: список до 6 тезисов.');
  return v.map((x) => str(x, 'тезис', 160) || '').filter(Boolean);
}

function htmlIn(v, required) {
  if (v === undefined || v === null) {
    if (required) throw err('invalid-argument', 'Укажите html — полную страницу обучения.');
    return undefined;
  }
  const s = String(v);
  if (required && s.trim().length < 200) throw err('invalid-argument', 'html слишком короткий: нужна полноценная страница обучения.');
  if (s.length > MAX_HTML) throw err('invalid-argument', `html больше ${MAX_HTML} символов. Сократите или разбейте на несколько обучений.`);
  return s;
}

const roleOf = (board, uid) => (board.owner === uid ? 'owner' : ((board.users || {})[uid] || {}).role || 'viewer');

export function canSeeTraining(board, uid, tid, t) {
  if (!t) return false;
  if (board.owner === uid || t.authorId === uid || t.public === true) return true;
  return ((board.users || {})[uid] || {}).training === tid;
}

async function loadBoard(db, boardIdRaw, uid) {
  const boardId = String(boardIdRaw || '');
  if (!ID_RE.test(boardId)) throw err('invalid-argument', 'Укажите board_id (из list_boards).');
  if (boardId.startsWith('local_')) throw err('failed-precondition', 'Обучения есть только в облачных проектах.');
  const board = await requireBoardReader(db, boardId, uid);
  return { boardId, board };
}

async function loadTraining(db, boardId, tidRaw) {
  const tid = String(tidRaw || '');
  if (!ID_RE.test(tid)) throw err('invalid-argument', 'Укажите training_id (из list_trainings).');
  const t = await db.get(`boards/${boardId}/trainings/${tid}`);
  if (!t) throw err('not-found', 'Обучение не найдено.');
  return { tid, t };
}

function assertCanEdit(board, uid, t) {
  if (board.owner === uid) return;
  if (t.authorId !== uid) throw err('permission-denied', 'Менять обучение может его автор или владелец проекта.');
  if (roleOf(board, uid) !== 'editor') throw err('permission-denied', 'Менять обучения могут редакторы и владелец проекта.');
}

const linkFor = (env, boardId, tid) => `${(env && env.SITE_URL) || 'https://blocko.cloud'}/board.html?b=${encodeURIComponent(boardId)}&learn=${encodeURIComponent(tid)}`;
const publicLinkFor = (env, pid) => `${(env && env.SITE_URL) || 'https://blocko.cloud'}/learn.html?p=${encodeURIComponent(pid)}`;

function brief(tid, t, board, uid) {
  const assigned = Object.entries(board.users || {}).filter(([, u]) => u && u.training === tid).map(([id, u]) => u.name || id);
  return {
    id: tid, title: t.title, summary: t.summary || '', points: t.points || [], audience: t.audience || '', format: t.format || 'guide',
    author: t.authorName || '', mine: t.authorId === uid, public: !!t.public, likes: (t.likes || []).length,
    assigned_to: board.owner === uid ? assigned : undefined, html_chars: (t.html || '').length,
  };
}

/** Обновить публичную копию (если обучение публичное) */
export async function syncPublicCopy(db, boardId, board, tid, t) {
  if (!t.public || !t.publicId) return;
  await db.set(`public_trainings/${t.publicId}`, {
    boardId, trainingId: tid, boardTitle: String(board.title || '').slice(0, 120), title: t.title, summary: t.summary || '',
    points: t.points || [], audience: t.audience || '', format: t.format || 'guide', html: t.html || '',
    authorName: t.authorName || '', updatedAt: Date.now(),
  });
}

// ---------- инструменты Claude (MCP) ----------
const S = (props, required = []) => ({ type: 'object', properties: props, required, additionalProperties: false });
const BOARD = { type: 'string', description: 'id проекта из list_boards' };
const TRAINING = { type: 'string', description: 'id обучения из list_trainings' };

const DESIGN_GUIDE = [
  'Как сделать обучение: сначала изучите проект через get_board и get_card — задачи, колонки, вкладки, чек-листы и описания.',
  'Обучение строится на реальной работе команды: цели, задачи, обязанности конкретной роли (например, менеджер по продажам, дизайнер, новый сотрудник), процессы и стандарты компании.',
  'html — полная самостоятельная страница (<!DOCTYPE html>…): весь CSS и JS внутри, без внешних скриптов и запросов к сети (они заблокированы). Можно Google Fonts через <link> и картинки https/data.',
  'Дизайн современный и адаптивный (телефон и компьютер), учитывайте светлую и тёмную тему через prefers-color-scheme; крупная типографика, карточки, прогресс, иконки-эмодзи или SVG.',
  'Можно интерактив на JS: вкладки, шаги/страницы с навигацией «Далее/Назад», раскрывающиеся блоки, тесты-квизы с проверкой ответов, чек-листы, симулятор диалога или скрипт звонка с ветками.',
  'Ссылки на карточки проекта: <a href="#card:ID_КАРТОЧКИ">текст</a> — по клику откроется карточка на доске. Используйте реальные id из get_board.',
  'Пишите на языке проекта. Не добавляйте рекламу, формы оплаты и сбор данных: это внутренний обучающий материал для сотрудников.',
].join(' ');

export const TRAINING_TOOLS = [
  {
    name: 'list_trainings', title: 'Обучения проекта', readOnly: true,
    description: 'Обучения в проекте, которые видит пользователь: владелец — все, остальные — свои, назначенные им и публичные.',
    inputSchema: S({ board_id: BOARD }, ['board_id']),
    async run(ctx, a) {
      const { uid, db } = ctx;
      const { boardId, board } = await loadBoard(db, a.board_id, uid);
      const rows = await db.listDocs(`boards/${boardId}/trainings`, 200);
      const list = rows.filter((r) => canSeeTraining(board, uid, r.id, r.data)).map((r) => brief(r.id, r.data, board, uid));
      return { board: { id: boardId, title: board.title }, trainings: list, can_create: ['owner', 'editor'].includes(roleOf(board, uid)) };
    },
  },
  {
    name: 'get_training', title: 'Открыть обучение', readOnly: true,
    description: 'Обучение целиком, включая html (например, чтобы его доработать через update_training).',
    inputSchema: S({ board_id: BOARD, training_id: TRAINING }, ['board_id', 'training_id']),
    async run(ctx, a) {
      const { uid, db, env } = ctx;
      const { boardId, board } = await loadBoard(db, a.board_id, uid);
      const { tid, t } = await loadTraining(db, boardId, a.training_id);
      if (!canSeeTraining(board, uid, tid, t)) throw err('permission-denied', 'Это обучение вам не назначено.');
      return { ...brief(tid, t, board, uid), html: t.html || '', url: linkFor(env, boardId, tid) };
    },
  },
  {
    name: 'create_training', title: 'Создать обучение', readOnly: false,
    description: `Создаёт обучающую страницу в проекте (владелец и редакторы). Владелец потом решает, кому её показать («Команда проекта» → обучение у участника). ${DESIGN_GUIDE}`,
    inputSchema: S({
      board_id: BOARD,
      title: { type: 'string', description: 'название, до 120 символов' },
      summary: { type: 'string', description: 'краткое описание для карточки в списке, до 400 символов' },
      points: { type: 'array', items: { type: 'string' }, description: '3–5 коротких тезисов: чему научит' },
      audience: { type: 'string', description: 'для кого: роль или отдел, например «Менеджер по продажам»' },
      format: { type: 'string', enum: FORMATS, description: 'guide — руководство, course — многошаговый курс, script — скрипт/питч, checklist — регламент-чек-лист' },
      html: { type: 'string', description: `полная HTML-страница до ${MAX_HTML} символов` },
    }, ['board_id', 'title', 'summary', 'html']),
    async run(ctx, a) {
      const { uid, db, env, token } = ctx;
      const { boardId, board } = await loadBoard(db, a.board_id, uid);
      if (!['owner', 'editor'].includes(roleOf(board, uid))) throw err('permission-denied', 'Создавать обучения могут владелец и редакторы проекта.');
      const tid = `tr_${Date.now().toString(36)}_${randomHex(3)}`;
      const me = (board.users || {})[uid] || {};
      const rec = {
        title: str(a.title, 'название', 120, true), summary: str(a.summary, 'описание', 400, true) || '',
        points: points(a.points) || [], audience: str(a.audience, 'для кого', 80) || '', format: a.format && FORMATS.includes(a.format) ? a.format : 'guide',
        html: htmlIn(a.html, true), authorId: uid, authorName: me.name || (token && token.name) || 'Участник',
        likes: [], public: false, via: 'claude', createdAt: Date.now(), updatedAt: Date.now(),
      };
      await db.set(`boards/${boardId}/trainings/${tid}`, rec);
      return {
        ok: true, training_id: tid, url: linkFor(env, boardId, tid),
        next: board.owner === uid
          ? 'Назначьте обучение людям: «Команда проекта» → у участника выберите это обучение.'
          : 'Владелец проекта решит, кому показать обучение. Вы видите его всегда.',
      };
    },
  },
  {
    name: 'update_training', title: 'Изменить обучение', readOnly: false,
    description: `Меняет обучение: автор — свои, владелец проекта — любые. Передавайте только то, что меняется; html заменяется целиком. ${DESIGN_GUIDE}`,
    inputSchema: S({
      board_id: BOARD, training_id: TRAINING,
      title: { type: 'string' }, summary: { type: 'string' }, points: { type: 'array', items: { type: 'string' } },
      audience: { type: 'string' }, format: { type: 'string', enum: FORMATS }, html: { type: 'string' },
    }, ['board_id', 'training_id']),
    async run(ctx, a) {
      const { uid, db, env } = ctx;
      const { boardId, board } = await loadBoard(db, a.board_id, uid);
      const { tid, t } = await loadTraining(db, boardId, a.training_id);
      assertCanEdit(board, uid, t);
      const patch = { updatedAt: Date.now(), via: 'claude' };
      const title = str(a.title, 'название', 120); if (title) patch.title = title;
      const summary = str(a.summary, 'описание', 400); if (summary !== undefined) patch.summary = summary;
      const pts = points(a.points); if (pts) patch.points = pts;
      const audience = str(a.audience, 'для кого', 80); if (audience !== undefined) patch.audience = audience;
      if (a.format !== undefined) { if (!FORMATS.includes(a.format)) throw err('invalid-argument', `format: одно из ${FORMATS.join(', ')}.`); patch.format = a.format; }
      const html = htmlIn(a.html, false); if (html !== undefined) { if (html.trim().length < 200) throw err('invalid-argument', 'html слишком короткий.'); patch.html = html; }
      await db.update(`boards/${boardId}/trainings/${tid}`, patch);
      await syncPublicCopy(db, boardId, board, tid, { ...t, ...patch });
      return { ok: true, url: linkFor(env, boardId, tid) };
    },
  },
  {
    name: 'assign_training', title: 'Назначить обучение', readOnly: false,
    description: 'Назначает участнику проекта обучение (владелец проекта): оно откроется у него в проекте. training_id: "none" — снять назначение. member — имя или id участника.',
    inputSchema: S({ board_id: BOARD, member: { type: 'string', description: 'имя участника или его id' }, training_id: { type: 'string', description: 'id обучения или "none"' } }, ['board_id', 'member', 'training_id']),
    async run(ctx, a) {
      const { uid, db } = ctx;
      const { boardId, board } = await loadBoard(db, a.board_id, uid);
      if (board.owner !== uid) throw err('permission-denied', 'Назначает обучения владелец проекта.');
      const team = [...new Set([board.owner, ...(board.members || [])].filter((x) => typeof x === 'string' && x))];
      const q = String(a.member || '').trim();
      let who = team.includes(q) ? q : '';
      if (!who) {
        const hit = team.filter((x) => String(((board.users || {})[x] || {}).name || '').trim().toLowerCase() === q.toLowerCase());
        if (hit.length !== 1) throw err('invalid-argument', hit.length ? `Несколько участников «${q}»: укажите id.` : `В проекте нет участника «${q}».`);
        who = hit[0];
      }
      const name = ((board.users || {})[who] || {}).name || 'Участник';
      if (String(a.training_id) === 'none') {
        await db.update(`boards/${boardId}`, { [`users.${who}.training`]: FV.delete() });
        return { ok: true, member: name, training: null };
      }
      const { tid, t } = await loadTraining(db, boardId, a.training_id);
      await db.update(`boards/${boardId}`, { [`users.${who}.training`]: tid });
      return { ok: true, member: name, training: t.title || tid };
    },
  },
  {
    name: 'set_training_public', title: 'Публичная ссылка на обучение', readOnly: false,
    description: 'Включает или выключает публичную ссылку на обучение (владелец проекта). По ссылке страницу видит любой человек без входа в Blocko — включайте только по просьбе пользователя.',
    inputSchema: S({ board_id: BOARD, training_id: TRAINING, public: { type: 'boolean' } }, ['board_id', 'training_id', 'public']),
    async run(ctx, a) {
      const r = await setTrainingPublic({ uid: ctx.uid, db: ctx.db, env: ctx.env, data: { boardId: a.board_id, trainingId: a.training_id, public: a.public === true } });
      return r.public ? { public: true, url: r.url } : { public: false };
    },
  },
  {
    name: 'delete_training', title: 'Удалить обучение', readOnly: false, destructive: true,
    description: 'Удаляет обучение навсегда (автор или владелец проекта), выключает его публичную ссылку и снимает назначения. Перед вызовом обязательно спросите пользователя. confirm_title — точное название.',
    inputSchema: S({ board_id: BOARD, training_id: TRAINING, confirm_title: { type: 'string', description: 'название обучения' } }, ['board_id', 'training_id', 'confirm_title']),
    async run(ctx, a) {
      const { boardId } = await loadBoard(ctx.db, a.board_id, ctx.uid);
      const { t } = await loadTraining(ctx.db, boardId, a.training_id);
      if (String(a.confirm_title || '').trim().toLowerCase() !== String(t.title || '').trim().toLowerCase()) throw err('invalid-argument', `Название не совпадает: обучение называется «${t.title}».`);
      await deleteTraining({ uid: ctx.uid, db: ctx.db, data: { boardId: a.board_id, trainingId: a.training_id } });
      return { ok: true, deleted: t.title };
    },
  },
];

// ---------- операции сайта ----------
async function setTrainingPublic(ctx) {
  const { uid, db, data, env } = ctx;
  const { boardId, board } = await loadBoard(db, data.boardId, uid);
  if (board.owner !== uid) throw err('permission-denied', 'Публичной ссылкой управляет владелец проекта.');
  const { tid, t } = await loadTraining(db, boardId, data.trainingId);
  if (data.public === true) {
    const publicId = t.publicId || randomHex(12);
    const next = { ...t, public: true, publicId };
    await db.update(`boards/${boardId}/trainings/${tid}`, { public: true, publicId, updatedAt: Date.now() });
    await syncPublicCopy(db, boardId, board, tid, next);
    return { public: true, publicId, url: publicLinkFor(env, publicId) };
  }
  await db.update(`boards/${boardId}/trainings/${tid}`, { public: false, updatedAt: Date.now() });
  if (t.publicId) await db.delete(`public_trainings/${t.publicId}`).catch(() => {});
  return { public: false };
}

async function syncTrainingPublic(ctx) {
  const { uid, db, data } = ctx;
  const { boardId, board } = await loadBoard(db, data.boardId, uid);
  const { tid, t } = await loadTraining(db, boardId, data.trainingId);
  assertCanEdit(board, uid, t);
  await syncPublicCopy(db, boardId, board, tid, t);
  return { ok: true };
}

async function deleteTraining(ctx) {
  const { uid, db, data } = ctx;
  const { boardId, board } = await loadBoard(db, data.boardId, uid);
  const { tid, t } = await loadTraining(db, boardId, data.trainingId);
  if (board.owner !== uid && t.authorId !== uid) throw err('permission-denied', 'Удалить обучение может его автор или владелец проекта.');
  await db.delete(`boards/${boardId}/trainings/${tid}`);
  if (t.publicId) await db.delete(`public_trainings/${t.publicId}`).catch(() => {});
  // Снять назначение у участников
  const patch = {};
  for (const [id, u] of Object.entries(board.users || {})) if (u && u.training === tid) patch[`users.${id}.training`] = FV.delete();
  if (Object.keys(patch).length) await db.update(`boards/${boardId}`, patch);
  return { ok: true };
}

export const TRAINING_HANDLERS = { setTrainingPublic, syncTrainingPublic, deleteTraining };
