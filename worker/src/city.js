// =====================================================================
// Blocko City — комната города одного проекта (Cloudflare Durable Object).
//
// Зачем: плавный онлайн и честная экономика без нагрузки на базу Blocko.
// - Одна комната на проект. Пока в городе никого нет, комната спит и ничего не стоит.
// - Вход: Firebase-токен в первом сообщении + проверка, что человек участник проекта.
// - Движение: клиенты шлют свою позицию только когда двигаются (3–4 раза в секунду),
//   комната пересылает её остальным и ничего не пишет на диск.
// - Блоки: заработанное в Blocko считается по доскам (не чаще раза в 5 минут на комнату),
//   покупки и бизнесы — только здесь, на сервере. Счёт один, статистика раздельная.
// - Город никак не меняет доски, задачи и лимиты проекта: из базы он только читает.
// =====================================================================
import Econ from './city-econ.js';
import Repeat from './repeat.js';
import { meetsAlarm } from './meets.js';
import { guestPass, isGuestToken } from './guests.js';

// Гость (по ссылке приглашения): ходит, говорит, показывает экран и камеру. Остальное — только участникам
const GUEST_MSG = new Set(['pos', 'voice', 'show', 'face', 'recNo', 'look', 'hear']);
// Внутренние новости команды гостю не отправляем
const MEMBER_ONLY = new Set(['standup', 'standupNote', 'owned', 'biz', 'econ']);

const WORK_TTL = 5 * 60 * 1000;
const POS_GAP = 50; // разослать — не чаще 20 раз в секунду (запоминаем каждое)
const NAME_MAX = 24;
const STATE_KEY = 'state';

const round2 = (v) => Math.round(Number(v) * 100) / 100;
const LEVEL_MAX = 64; // этаж героя: 0 — улица и лобби, дальше этажи бизнес-центра и дома
const LOOK_LEN = 24, LOOK_MAX = 31; // внешность — до 24 чисел-выборов (кожа, причёска, одежда, пол, аксессуары и их цвета)
const levelOf = (v) => (Number.isFinite(Number(v)) ? Math.max(0, Math.min(LEVEL_MAX, Math.floor(Number(v)))) : 0);
function normLook(v) {
  if (!Array.isArray(v) || !v.length) return null;
  return v.slice(0, LOOK_LEN).map((n) => (Number.isFinite(Number(n)) ? Math.max(0, Math.min(LOOK_MAX, Math.floor(Number(n)))) : 0));
}
const finite = (v) => Number.isFinite(Number(v));
// Голос рядом: id соединения Cloudflare Realtime (его проверяет сервер звонков) и включён ли микрофон
const VOICE_SID = /^[A-Za-z0-9_-]{8,128}$/;
const VOICE_GAP = 200;
const HEAR_GAP = 1000;
const voiceOf = (msg) => ({ sid: typeof msg.sid === 'string' && VOICE_SID.test(msg.sid) ? msg.sid : null, mic: msg.mic === true });
// Показ в переговорной и зале (экран или камера) и запись планёрки: кто что делает в какой комнате
const SHOW_ROOMS = ['meeting', 'hall'];
const SHOW_KINDS = ['screen', 'cam'];
const SHOW_GAP = 500;
const roomOfMsg = (v) => (SHOW_ROOMS.includes(v) ? v : null);
// замок изнутри: кабинет директора (c0), переговорная, зал; тонировка — их стёкла и окна директора на улицу (street)
const LOCK_ROOMS = ['meeting', 'hall', 'c0'];
const GLASS_KEYS = ['meeting', 'hall', 'c0', 'street'];
const GLASS_GAP = 250;
/** Тонировка из документа доски: { meeting, hall, c0, street } от 0 до 1 с шагом 0,05 */
export function normGlass(v) {
  const o = v && typeof v === 'object' ? v : {};
  const out = {};
  for (const k of GLASS_KEYS) { const n = Number(o[k]); out[k] = Number.isFinite(n) ? Math.round(Math.max(0, Math.min(1, n)) * 20) / 20 : 0; }
  return out;
}
/** Комната, где сейчас человек, по его последнему pos (g — «этаж:зона»; этаж офиса — 1) */
const zoneOfSession = (session) => (typeof session.g === 'string' && session.g.startsWith('1:') ? session.g.slice(2) : '');
// Планёрка: очередь выступающих с таймером; помним в комнате, пока она жива (новые видят её при входе)
const UID_RE = /^[A-Za-z0-9_-]{1,128}$/;
const STANDUP_STALE = 3 * 3600 * 1000;
const NOTE_MAX = 400;
const cutNote = (v) => String(v || '').replace(/\r/g, '').trim().slice(0, NOTE_MAX);

/**
 * Логика комнаты без Cloudflare: её проверяют тесты.
 * store — {get, put}; db — FirestoreRest (get, listDocs); verify(token) → {uid};
 * peers() — данные всех подключённых (у каждого {uid, name, pos, lastPos}).
 * notify(uid, {title, body, url, button}) → true, если ушло в Telegram.
 */
const URGENT_GAP = 60 * 60 * 1000; // одному человеку — не чаще раза в час
const URGENT_DAY = 10; // от одного человека — не больше 10 в день
const URGENT_MAX = 500;
// Стук в кабинет и приглашения: knock — стучу, meet — зову в переговорную, come — зову к себе
// партия за игровым столиком — для экрана чилл-зоны: только то, что видно зрителю
const CAST_KINDS = ['chess', 'checkers', 'battleship', 'connect4', 'reversi'];
const CAST_GAP = 250;
const castName = (v) => String(v || '').replace(/\s+/g, ' ').trim().slice(0, 40);
const small = (v, max) => Math.max(0, Math.min(max, Math.floor(Number(v) || 0)));
/** Проверенная трансляция партии или null; off — партия закончилась */
export function normCast(msg) {
  if (msg && msg.off) return { off: true };
  if (!msg || !CAST_KINDS.includes(msg.kind)) return null;
  const board = String(msg.board || '');
  if (board.length > 200 || !/^[.\w]*$/.test(board)) return null;
  const n = msg.names && typeof msg.names === 'object' ? msg.names : {};
  return { kind: msg.kind, table: small(msg.table, 9), ai: msg.ai === true, names: { 1: castName(n[1]), 2: castName(n[2]) }, turn: small(msg.turn, 3), winner: small(msg.winner, 3), waiting: msg.waiting === true, board };
}
const KNOCK_KINDS = ['knock', 'meet', 'come'];
const KNOCK_ANS = ['in', 'later', 'go'];
const KNOCK_GAP = 15 * 1000; // одному и тому же — не чаще раза в 15 секунд
const TASK_DAY = 60; // уведомлений о новых задачах от одного человека в день

export function createCityLogic({ boardId, store, db, verify, now = () => Date.now(), peers = () => [], notify = async () => false }) {
  let state = null;
  const standups = {}; // room → { host, order, cur, dur, at, ended, notes }
  const liveStandups = () => {
    const out = {};
    for (const [room, st] of Object.entries(standups)) if (st && !st.ended && now() - st.at < STANDUP_STALE) out[room] = st;
    return out;
  };
  let work = null; // { at, byUid: {uid: {amount, tasks}}, board }

  async function loadState() {
    if (!state) state = (await store.get(STATE_KEY)) || { players: {}, owners: {} };
    return state;
  }
  const save = () => store.put(STATE_KEY, state);

  function player(uid) {
    if (!state.players[uid]) state.players[uid] = { spent: 0, business: 0, owned: {}, biz: null, bizSince: 0, nick: '' };
    return state.players[uid];
  }

  async function loadWork(force) {
    if (!force && work && now() - work.at < WORK_TTL) return work;
    const board = await db.get(`boards/${boardId}`);
    const cards = board ? (await db.listDocs(`boards/${boardId}/cards`, 3000)).map((d) => ({ id: d.id, ...d.data })) : [];
    const columns = (board && board.columns) || [];
    const isDone = (colId) => Repeat.isDoneColumn(columns, colId);
    const byUid = {};
    const people = new Set([...(board && board.members) || [], board && board.owner].filter(Boolean));
    for (const uid of people) byUid[uid] = Econ.workEarned(cards, isDone, uid);
    work = { at: now(), byUid, board };
    return work;
  }

  function econView(uid) {
    const p = player(uid);
    const w = (work && work.byUid[uid]) || { amount: 0, tasks: 0 };
    const acc = Econ.account({ work: w.amount, business: p.business, spent: p.spent });
    return {
      ...acc, tasks: w.tasks, owned: p.owned, business: p.biz,
      pending: p.biz ? Econ.passiveIncome(p.biz, p.bizSince, now()) : 0,
    };
  }

  const displayName = (uid) => {
    const p = state.players[uid];
    if (p && p.nick) return p.nick;
    const u = work && work.board && work.board.users && work.board.users[uid];
    return (u && u.name) || 'Коллега';
  };

  const prefsOf = (uid) => ({ noUrgent: !!player(uid).noUrgent });

  /** Срочное сообщение коллеге в Telegram: только участнику, с лимитами и выключателем у получателя */
  async function urgent(uid, msg) {
    const to = String(msg.to || '');
    const text = String(msg.text || '').replace(/\s+/g, ' ').trim().slice(0, URGENT_MAX);
    const b = work.board || {};
    const isMember = (id) => id === b.owner || (b.members || []).includes(id);
    if (!to || to === uid || !isMember(to)) return err('bad', 'Этого человека нет в проекте.');
    if (!text) return err('bad', 'Напишите текст сообщения.');
    if (state.players[to] && state.players[to].noUrgent) return err('off', 'Коллега выключил срочные сообщения из города. Напишите обычное.');
    const u = state.urgent || (state.urgent = { pairs: {}, days: {} });
    const t = now();
    const day = new Date(t).toISOString().slice(0, 10);
    const pair = `${uid}>${to}`;
    if (u.pairs[pair] && t - u.pairs[pair] < URGENT_GAP) return err('often', 'Этому коллеге срочное уже ушло меньше часа назад.');
    const mine = u.days[uid] && u.days[uid].d === day ? u.days[uid] : { d: day, n: 0 };
    if (mine.n >= URGENT_DAY) return err('limit', 'На сегодня срочные сообщения закончились (10 в день).');
    const ok = await notify(to, {
      title: `Срочно от ${displayName(uid)} · ${String(b.title || 'Blocko City').slice(0, 80)}`,
      body: text,
      url: `board.html?b=${encodeURIComponent(boardId)}`,
      button: 'Открыть доску',
    }).catch(() => false);
    if (!ok) return err('tg', 'У коллеги не подключён Telegram. Напишите обычное сообщение.');
    u.pairs[pair] = t;
    for (const k of Object.keys(u.pairs)) if (t - u.pairs[k] >= URGENT_GAP) delete u.pairs[k];
    u.days[uid] = { d: day, n: mine.n + 1 };
    await save();
    return [{ to: 'self', msg: { t: 'urgentOk', to, left: URGENT_DAY - mine.n - 1 } }];
  }

  const err = (code, text) => [{ to: 'self', msg: { t: 'err', code, text } }];
  const memberOf = (id) => { const b = work.board || {}; return !!id && (id === b.owner || (b.members || []).includes(id)); };
  const online = (id) => peers().some((p) => p.uid === id);

  /** Постучать в кабинет, позвать в переговорную или к себе: живое сообщение коллеге в офисе */
  function knock(uid, msg) {
    const to = String(msg.to || '');
    const kind = KNOCK_KINDS.includes(msg.kind) ? msg.kind : 'knock';
    if (!to || to === uid || !memberOf(to)) return err('bad', 'Этого человека нет в проекте.');
    if (!online(to)) return err('away', 'Коллеги сейчас нет в офисе. Напишите ему в чат.');
    const k = state.knocks || (state.knocks = {});
    const t = now(), pair = `${uid}>${to}:${kind}`;
    if (k[pair] && t - k[pair] < KNOCK_GAP) return err('often', 'Вы только что звали. Подождите ответа.');
    k[pair] = t;
    for (const key of Object.keys(k)) if (t - k[key] >= KNOCK_GAP) delete k[key];
    return [
      { to, msg: { t: 'knock', from: uid, name: displayName(uid), kind } },
      { to: 'self', msg: { t: 'knockSent', to, kind } },
    ];
  }

  function knockAns(uid, msg) {
    const to = String(msg.to || '');
    const kind = KNOCK_KINDS.includes(msg.kind) ? msg.kind : 'knock';
    const ans = KNOCK_ANS.includes(msg.ans) ? msg.ans : 'later';
    if (!to || to === uid || !memberOf(to)) return err('bad', 'Этого человека нет в проекте.');
    return [{ to, msg: { t: 'knockAns', from: uid, name: displayName(uid), kind, ans } }];
  }

  /** Новая задача из офиса: исполнитель в офисе — видит сразу, нет — получает в Telegram */
  async function taskPing(uid, msg) {
    const to = String(msg.to || '');
    const title = String(msg.title || '').replace(/\s+/g, ' ').trim().slice(0, 200);
    const cardId = typeof msg.card === 'string' && /^[A-Za-z0-9_-]{1,80}$/.test(msg.card) ? msg.card : '';
    if (!to || to === uid || !memberOf(to)) return err('bad', 'Этого человека нет в проекте.');
    if (!title) return [];
    const d = state.taskDays || (state.taskDays = {});
    const day = new Date(now()).toISOString().slice(0, 10);
    const mine = d[uid] && d[uid].d === day ? d[uid] : { d: day, n: 0 };
    if (mine.n >= TASK_DAY) return [];
    d[uid] = { d: day, n: mine.n + 1 };
    for (const key of Object.keys(d)) if (d[key].d !== day) delete d[key];
    await save();
    const ping = { t: 'task', from: uid, name: displayName(uid), title, card: cardId };
    if (online(to)) return [{ to, msg: ping }, { to: 'self', msg: { t: 'taskSent', to, live: true } }];
    const b = work.board || {};
    const ok = await notify(to, {
      title: `Новая задача от ${displayName(uid)} · ${String(b.title || 'Blocko').slice(0, 80)}`,
      body: title,
      url: `board.html?b=${encodeURIComponent(boardId)}${cardId ? `&c=${encodeURIComponent(cardId)}` : ''}`,
      button: 'Открыть задачу',
    }).catch(() => false);
    return [{ to: 'self', msg: { t: 'taskSent', to, live: false, tg: !!ok } }];
  }
  const econMsg = (uid) => ({ t: 'econ', econ: econView(uid) });

  function charge(uid, price) {
    const view = econView(uid);
    if (view.balance < price) return false;
    player(uid).spent += price;
    return true;
  }

  /** Доля владельцу бизнеса (если он есть и это не сам покупатель) */
  function payOwner(type, amount, buyer, out) {
    const owner = state.owners[type];
    if (!owner || owner === buyer) return;
    const cut = Econ.ownerCut(type, amount);
    if (cut <= 0) return;
    player(owner).business += cut;
    out.push({ to: owner, msg: econMsg(owner) });
  }

  /** Вход гостя: пропуск от ссылки приглашения, только в офис своего проекта */
  async function helloGuest(session, raw) {
    let pass;
    try { pass = await guestPass(db, raw, now()); } catch (e) { return err('auth', (e && e.message) || 'Откройте ссылку приглашения ещё раз.'); }
    if (pass.board !== boardId) return err('denied', 'Эта ссылка от другого офиса.');
    await loadState();
    await loadWork(false);
    session.uid = pass.uid;
    session.guest = true;
    session.name = pass.name;
    session.lastPos = 0;
    const players = peerList(session, pass.uid);
    return [
      { to: 'self', msg: { t: 'welcome', guest: true, standups: {}, you: pass.uid, name: pass.name, look: null, econ: null, owners: {}, players, homes: {}, prefs: {}, ...(state.seats ? { seats: state.seats } : {}) } },
      { to: 'others', msg: { t: 'join', id: pass.uid, name: pass.name, look: null, guest: true } },
    ];
  }
  const nameOf = (p) => (p.guest ? String(p.name || 'Гость') : displayName(p.uid));
  const peerList = (session, me) => peers()
    .filter((p) => p !== session && p.uid && p.uid !== me)
    .map((p) => ({ id: p.uid, name: nameOf(p), pos: p.pos || null, look: p.guest ? (p.look || null) : (player(p.uid).look || null), ...(p.guest ? { guest: true } : {}), ...(p.voice ? { voice: p.voice } : {}),
      ...(p.show ? { show: p.show } : {}), ...(p.face ? { face: p.face } : {}), ...(p.rec ? { rec: p.rec } : {}), ...(p.recNo ? { recNo: p.recNo } : {}),
      ...(p.lock ? { lock: p.lock } : {}) }));

  async function hello(session, msg) {
    if (isGuestToken(msg.token)) return helloGuest(session, String(msg.token));
    let token;
    try { token = await verify(String(msg.token || '')); } catch (e) { return err('auth', 'Войдите в Blocko ещё раз.'); }
    await loadState();
    const w = await loadWork(false);
    let board = w.board;
    const allowed = (b) => b && (b.owner === token.uid || (b.members || []).includes(token.uid));
    if (!allowed(board)) {
      board = (await loadWork(true)).board; // вдруг человека только что добавили
      if (!allowed(board)) return err('denied', 'Этот город только для участников проекта.');
    }
    if (!work.byUid[token.uid]) work.byUid[token.uid] = { amount: 0, tasks: 0 };
    session.uid = token.uid;
    session.name = displayName(token.uid);
    session.lastPos = 0;
    player(token.uid);
    const players = peerList(session, token.uid);
    const homes = {};
    for (const [id, p] of Object.entries(state.players)) {
      if (p.owned && (p.owned.house || p.owned.car)) homes[id] = { house: p.owned.house || null, car: p.owned.car || null, name: displayName(id) };
    }
    return [
      { to: 'self', msg: { t: 'welcome', standups: liveStandups(), you: token.uid, name: session.name, look: player(token.uid).look || null, econ: econView(token.uid), owners: state.owners, players, homes, prefs: prefsOf(token.uid) } },
      { to: 'others', msg: { t: 'join', id: token.uid, name: session.name, look: player(token.uid).look || null } },
    ];
  }

  async function onMessage(session, raw) {
    let msg;
    try { msg = JSON.parse(String(raw)); } catch (e) { return err('bad', 'Непонятное сообщение.'); }
    if (!msg || typeof msg !== 'object') return err('bad', 'Непонятное сообщение.');
    if (msg.t === 'hello') return hello(session, msg);
    if (!session.uid) return err('auth', 'Сначала вход.');
    const uid = session.uid;
    if (session.guest && !GUEST_MSG.has(msg.t)) return err('guest', 'Гостю это недоступно.');
    if (session.guest && msg.t === 'look') {
      const look = normLook(msg.look);
      if (!look) return err('bad', 'Не получилось сохранить внешность.');
      session.look = look; // у гостя внешность живёт, пока он в офисе
      return [{ to: 'all', msg: { t: 'look', id: uid, look } }];
    }

    // сколько мест в офисе: говорят сотрудники (они читают тариф владельца), гости строят этаж точно так же
    if (msg.t === 'seats') {
      const n = Number(msg.n);
      if (!Number.isInteger(n) || n < 1 || n > 100 || n === state.seats) return [];
      state.seats = n;
      await save();
      return [{ to: 'others', msg: { t: 'seats', n } }];
    }

    if (msg.t === 'pos') {
      // Место героя видят все в офисе, всегда. Сервер ничего не выбрасывает: даже слишком частое сообщение
      // запоминается (последнее «остановился» или «зашёл в комнату» не теряется), а разослать его поможет следующее.
      const t = now();
      if (![msg.x, msg.z].every(finite)) return [];
      const m = ['walk', 'bike', 'car', 'sit'].includes(msg.m) ? msg.m : 'walk'; // sit — сидит в кресле офиса
      session.pos = { x: round2(msg.x), z: round2(msg.z), r: round2(msg.r || 0), m, l: levelOf(msg.l) };
      const g = typeof msg.g === 'string' && /^[a-z0-9:-]{1,24}$/.test(msg.g) ? msg.g : '';
      const zoneChanged = g !== (session.g || '');
      session.g = g;
      // вышел из комнаты, которую закрыл изнутри, — замок снимается сам
      const freed = session.lock && zoneOfSession(session) !== session.lock ? session.lock : '';
      if (freed) session.lock = null;
      const unlock = freed ? [{ to: 'all', msg: { t: 'lock', id: uid, room: freed, on: false } }] : [];
      if (!zoneChanged && t - (session.lastPos || 0) < POS_GAP) return unlock;
      session.lastPos = t;
      return [...unlock, { to: 'others', msg: { t: 'pos', id: uid, ...session.pos, ...(g ? { g } : {}) } }];
    }

    if (msg.t === 'voice') {
      const t = now();
      // состояние запоминаем всегда; повтор того же чаще VOICE_GAP не рассылаем, а изменение — сразу
      // (раньше «микрофон включён» сразу после «подключился» терялось, и человека не было слышно)
      const v = voiceOf(msg);
      const same = session.voice && session.voice.sid === v.sid && session.voice.mic === v.mic;
      session.voice = v;
      if (same && t - (session.lastVoice || 0) < VOICE_GAP) return [];
      session.lastVoice = t;
      return [{ to: 'others', msg: { t: 'voice', id: uid, ...session.voice } }];
    }

    // кого я слышу (звук от них реально идёт): говорящий видит, слышат ли его
    if (msg.t === 'hear') {
      const t = now();
      if (t - (session.lastHear || 0) < HEAR_GAP) return [];
      session.lastHear = t;
      const ids = Array.isArray(msg.ids) ? msg.ids.filter((x) => typeof x === 'string' && UID_RE.test(x)).slice(0, 40) : [];
      return [{ to: 'others', msg: { t: 'hear', id: uid, ids } }];
    }

    // замок изнутри: закрыть может тот, кто в комнате; снимается кнопкой, выходом из комнаты или уходом из офиса
    if (msg.t === 'lock') {
      const room = LOCK_ROOMS.includes(msg.room) ? msg.room : null;
      if (!room) return err('bad', 'Замок есть только у кабинета директора, переговорной и зала.');
      if (msg.on !== true) {
        if (session.lock !== room) return [];
        session.lock = null;
        return [{ to: 'all', msg: { t: 'lock', id: uid, room, on: false } }];
      }
      if (zoneOfSession(session) !== room) return err('bad', 'Закрыть дверь можно только изнутри.');
      const other = peers().find((p) => p !== session && p.uid && p.uid !== uid && p.lock === room);
      if (other) return err('busy', 'Дверь уже закрыта изнутри.');
      session.lock = room;
      return [{ to: 'all', msg: { t: 'lock', id: uid, room, on: true } }];
    }

    // показ: { room, kind: 'screen'|'cam'|'' (выключил), sid } — у всех, новые узнают из welcome
    if (msg.t === 'show' || msg.t === 'rec' || msg.t === 'recNo' || msg.t === 'face') {
      const t = now();
      // у показа, камеры и записи — свой счётчик: камера сразу после показа не должна глушить показ
      const gaps = session.gaps || (session.gaps = {});
      if (t - (gaps[msg.t] || 0) < SHOW_GAP) return err('slow', 'Подождите секунду.');
      gaps[msg.t] = t;
      const room = roomOfMsg(msg.room);
      if (msg.t === 'face') {
        // камера: в переговорной и зале — квадратик на экране комнаты, в других местах — голограмма над головой
        const sid = typeof msg.sid === 'string' && VOICE_SID.test(msg.sid) ? msg.sid : null;
        // big — крупное видео над головой ведущего на сцене зала (только при своём показе в зале)
        const big = msg.big === true && room === 'hall' && !!session.show && session.show.room === 'hall';
        session.face = msg.on === true && sid ? { room, sid, at: t, ...(big ? { big: true } : {}) } : null;
        return [{ to: 'others', msg: { t: 'face', id: uid, ...(session.face || { room, sid: null, at: t }), on: !!session.face } }];
      }
      if (msg.t === 'show') {
        const kind = SHOW_KINDS.includes(msg.kind) ? msg.kind : '';
        const sid = typeof msg.sid === 'string' && VOICE_SID.test(msg.sid) ? msg.sid : null;
        // повтор того же показа (напоминание раз в минуту) не делает его «новее» чужого
        const same = session.show && session.show.room === room && session.show.kind === kind && session.show.sid === sid;
        session.show = kind && room && sid ? { room, kind, sid, at: same ? session.show.at : t } : null;
        return [{ to: 'others', msg: { t: 'show', id: uid, ...(session.show || { room, kind: '', sid: null, at: t }) } }];
      }
      // запись: включил или выключил; recNo — «не согласен»: мой голос не пишут
      const on = msg.on === true && !!room;
      if (msg.t === 'rec') session.rec = on ? { room, at: t } : null;
      else session.recNo = on ? { room, at: t } : null;
      return [{ to: 'all', msg: { t: msg.t, id: uid, room, on, at: t } }];
    }

    await loadState();
    await loadWork(false);
    const out = [];

    // тонировка стёкол: меняет тот, кто внутри комнаты (окна на улицу — из кабинета директора); хранится в доске
    if (msg.t === 'glass') {
      const key = GLASS_KEYS.includes(msg.key) ? msg.key : null;
      if (!key) return err('bad', 'Тонировка есть у переговорной, зала и кабинета директора.');
      if (zoneOfSession(session) !== (key === 'street' ? 'c0' : key)) return err('bad', 'Затемнить стёкла можно только изнутри комнаты.');
      const t = now();
      if (t - (session.lastGlass || 0) < GLASS_GAP) return err('slow', 'Подождите секунду.');
      session.lastGlass = t;
      // свежая доска: тонировку мог поменять и Claude, и другой человек
      let b = work.board || {};
      try { b = (await db.get(`boards/${boardId}`)) || b; } catch (e) { /* остаётся то, что было */ }
      const glass = { ...normGlass(b.officeGlass), [key]: normGlass({ [key]: msg.level })[key] };
      if (work.board) work.board.officeGlass = glass;
      if (db.update) { try { await db.update(`boards/${boardId}`, { officeGlass: glass }); } catch (e) { /* в комнате всё равно видно сразу; в доске — при следующей попытке */ } }
      return [{ to: 'all', msg: { t: 'glass', glass, by: uid } }];
    }

    // планёрка: начать, следующий, завершить. Начать может любой, если сейчас её нет; менять — ведущий или руководитель
    if (msg.t === 'standup') {
      const room = roomOfMsg(msg.room);
      if (!room) return err('bad', 'Планёрку проводят в переговорной или зале.');
      const v = msg.st && typeof msg.st === 'object' ? msg.st : {};
      const cur = standups[room];
      const alive = cur && !cur.ended && now() - cur.at < STANDUP_STALE;
      const boss = (work.board || {}).owner === uid;
      if (alive && cur.host !== uid && !boss) return err('denied', 'Планёрку ведёт другой человек.');
      const order = (Array.isArray(v.order) ? v.order : []).filter((x) => typeof x === 'string' && UID_RE.test(x)).slice(0, 30);
      if (!order.length) return err('bad', 'Некому выступать.');
      const st = {
        host: alive ? cur.host : uid,
        order: [...new Set(order)],
        cur: Math.max(0, Math.min(order.length, Math.floor(Number(v.cur) || 0))),
        dur: Math.max(30, Math.min(900, Math.floor(Number(v.dur) || 120))),
        at: now(),
        ended: v.ended === true,
        notes: alive ? cur.notes : {},
      };
      if (st.cur >= st.order.length) st.ended = true;
      standups[room] = st;
      return [{ to: 'all', msg: { t: 'standup', room, by: uid, st } }];
    }
    if (msg.t === 'standupNote') {
      const room = roomOfMsg(msg.room);
      const cur = room && standups[room];
      if (!cur || cur.ended) return err('bad', 'Планёрка уже закончилась.');
      const n = msg.note && typeof msg.note === 'object' ? msg.note : {};
      const note = { did: cutNote(n.did), today: cutNote(n.today), block: cutNote(n.block) };
      cur.notes = { ...cur.notes, [uid]: note };
      return [{ to: 'all', msg: { t: 'standupNote', room, id: uid, note } }];
    }

    // руководитель останавливает показ или запись у всех в комнате
    if (msg.t === 'showStop' || msg.t === 'recStop') {
      const b = work.board || {};
      if (b.owner !== uid) return err('denied', 'Остановить может только руководитель проекта.');
      const room = roomOfMsg(msg.room);
      if (!room) return err('bad', 'Непонятная комната.');
      return [{ to: 'all', msg: { t: msg.t, room, by: uid } }];
    }

    // подсел к ожидающему за игровым столиком, но выбрал ИИ: сказать ожидающему
    if (msg.t === 'gameNo') {
      const to = typeof msg.to === 'string' && UID_RE.test(msg.to) ? msg.to : '';
      if (!to || to === uid) return err('bad', 'Некому сказать.');
      const t = now();
      if (t - (session.lastGameNo || 0) < 3000) return [];
      session.lastGameNo = t;
      const table = Math.max(0, Math.min(9, Math.floor(Number(msg.table) || 0)));
      return [{ to, msg: { t: 'gameNo', from: uid, name: displayName(uid), table } }];
    }

    if (msg.t === 'gameCast') {
      const t = now();
      const c = normCast(msg.cast);
      if (!c) return err('bad', 'Непонятная партия.');
      if (!c.off && t - (session.lastCast || 0) < CAST_GAP) return [];
      session.lastCast = t;
      return [{ to: 'all', msg: { t: 'gameCast', from: uid, cast: c } }];
    }

    if (msg.t === 'econ') return [{ to: 'self', msg: econMsg(uid) }];

    if (msg.t === 'urgent') return urgent(uid, msg);
    if (msg.t === 'knock') return knock(uid, msg);
    if (msg.t === 'knockAns') return knockAns(uid, msg);
    if (msg.t === 'task') return taskPing(uid, msg);

    if (msg.t === 'urgentOff') {
      player(uid).noUrgent = !!msg.off;
      await save();
      return [{ to: 'self', msg: { t: 'prefs', ...prefsOf(uid) } }];
    }

    if (msg.t === 'look') {
      const look = normLook(msg.look);
      if (!look) return err('bad', 'Не получилось сохранить внешность.');
      player(uid).look = look;
      await save();
      return [{ to: 'all', msg: { t: 'look', id: uid, look } }];
    }

    if (msg.t === 'name') {
      const name = String(msg.name || '').replace(/\s+/g, ' ').trim().slice(0, NAME_MAX).trim();
      player(uid).nick = name;
      session.name = displayName(uid);
      await save();
      return [{ to: 'all', msg: { t: 'name', id: uid, name: session.name } }];
    }

    if (msg.t === 'buy') {
      const item = Object.prototype.hasOwnProperty.call(Econ.ITEMS, msg.item) ? Econ.ITEMS[msg.item] : null;
      if (!item) return err('bad', 'Такого нет в продаже.');
      const p = player(uid);
      if (item.kind === 'house' && !p.owned.lot) return err('lot', 'Сначала купите участок.');
      if (item.kind === 'lot' && p.owned.lot) return err('have', 'Участок уже есть.');
      if (!charge(uid, item.price)) return err('money', 'Не хватает блоков.');
      if (item.kind === 'look' || item.kind === 'desk') p.owned.items = Array.from(new Set([...(p.owned.items || []), msg.item]));
      else p.owned[item.kind] = item.kind === 'lot' ? true : msg.item;
      if (item.kind === 'car') payOwner('carDealer', item.price, uid, out);
      if (item.kind === 'house') payOwner('builder', item.price, uid, out);
      await save();
      return [{ to: 'self', msg: econMsg(uid) }, { to: 'all', msg: { t: 'owned', id: uid, owned: p.owned } }, ...out];
    }

    if (msg.t === 'bizBuy') {
      const type = msg.type;
      const b = Object.prototype.hasOwnProperty.call(Econ.BUSINESSES, type) ? Econ.BUSINESSES[type] : null;
      if (!b) return err('bad', 'Такого бизнеса нет.');
      const p = player(uid);
      if (p.biz) return err('one', 'У героя может быть только один бизнес.');
      if (state.owners[type]) return err('taken', 'Этот бизнес уже купил коллега.');
      if (!charge(uid, b.price)) return err('money', 'Не хватает блоков.');
      p.biz = type;
      p.bizSince = now();
      state.owners[type] = uid;
      await save();
      return [{ to: 'self', msg: econMsg(uid) }, { to: 'all', msg: { t: 'biz', owners: state.owners } }];
    }

    if (msg.t === 'service') {
      const b = Object.prototype.hasOwnProperty.call(Econ.BUSINESSES, msg.biz) ? Econ.BUSINESSES[msg.biz] : null;
      const s = b && Object.prototype.hasOwnProperty.call(b.services, msg.service) ? b.services[msg.service] : null;
      if (!s) return err('bad', 'Такой услуги нет.');
      if (!charge(uid, s.price)) return err('money', 'Не хватает блоков.');
      payOwner(msg.biz, s.price, uid, out);
      await save();
      return [{ to: 'self', msg: { ...econMsg(uid), bought: { biz: msg.biz, service: msg.service } } }, ...out];
    }

    if (msg.t === 'collect') {
      const p = player(uid);
      if (!p.biz) return err('bad', 'Бизнеса пока нет.');
      const got = Econ.passiveIncome(p.biz, p.bizSince, now());
      if (got > 0) {
        p.business += got;
        p.bizSince = now();
        await save();
      }
      return [{ to: 'self', msg: { ...econMsg(uid), collected: got } }];
    }

    return err('bad', 'Неизвестное действие.');
  }

  return { onMessage, leave: (session) => (session.uid ? [{ to: 'others', msg: { t: 'leave', id: session.uid } }] : []) };
}

/** Durable Object: одна комната на проект, WebSocket с «засыпанием» (hibernation) */
export class CityRoom {
  constructor(ctx, env, deps = {}) {
    this.ctx = ctx;
    this.env = env;
    this.deps = deps;
    this.logic = null;
  }

  getLogic(boardId) {
    if (this.logic) return this.logic;
    const { getDb, verify, notify } = this.deps;
    this.logic = createCityLogic({
      notify: notify ? (uid, m) => notify(this.env, uid, m) : undefined,
      boardId,
      store: { get: (k) => this.ctx.storage.get(k), put: (k, v) => this.ctx.storage.put(k, v) },
      db: getDb(this.env),
      verify: (token) => verify(token, this.env.FIREBASE_PROJECT_ID || 'blocko-pro'),
      peers: () => this.ctx.getWebSockets().map((ws) => ws.deserializeAttachment() || {}),
    });
    return this.logic;
  }

  // ---------- созвоны: будильник «за 10 минут» и «начался» ----------
  async runMeets(boardId) {
    const { getDb } = this.deps;
    const sent = (await this.ctx.storage.get('meetSent')) || {};
    const r = await meetsAlarm({
      db: getDb(this.env), env: this.env, fetchImpl: this.deps.fetch || ((...a) => fetch(...a)), boardId, sent,
      live: (uids, msg) => this.deliverTo(uids, msg),
    });
    await this.ctx.storage.put('meetSent', r.sent);
    if (r.next) await this.ctx.storage.setAlarm(r.next);
    else await this.ctx.storage.deleteAlarm();
    return r;
  }

  async alarm() {
    const boardId = await this.ctx.storage.get('meetBoard');
    if (!boardId) return;
    try { await this.runMeets(boardId); } catch (e) {
      console.error('[city meets]', e && e.stack ? e.stack : e);
      await this.ctx.storage.setAlarm(Date.now() + 60000); // база не ответила — попробуем через минуту
    }
  }

  /** Живое сообщение тем, кто сейчас в офисе (по uid) */
  deliverTo(uids, msg) {
    const want = new Set(uids);
    const text = JSON.stringify(msg);
    for (const ws of this.ctx.getWebSockets()) {
      const s = ws.deserializeAttachment() || {};
      if (s.uid && want.has(s.uid)) { try { ws.send(text); } catch (e) { /* закрыт */ } }
    }
  }

  async fetch(request) {
    if (request.headers.get('X-City-Arm') === '1') {
      const boardId = request.headers.get('X-City-Board') || '';
      if (!/^[A-Za-z0-9_-]{1,128}$/.test(boardId)) return new Response('bad', { status: 400 });
      await this.ctx.storage.put('meetBoard', boardId);
      await this.runMeets(boardId);
      return new Response('ok');
    }
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
    const boardId = request.headers.get('X-City-Board') || '';
    const pair = new WebSocketPair();
    this.ctx.acceptWebSocket(pair[1]);
    pair[1].serializeAttachment({ boardId });
    return new Response(null, { status: 101, webSocket: pair[0] });
  }

  async webSocketMessage(ws, raw) {
    const session = ws.deserializeAttachment() || {};
    const text = String(raw);
    // вход несёт токен Firebase: он бывает длиннее обычных сообщений
    if (text.length > (text.startsWith('{"t":"hello"') ? 8000 : 2000)) return;
    let out;
    try {
      out = await this.getLogic(session.boardId).onMessage(session, text);
    } catch (e) {
      console.error('[city]', e && e.stack ? e.stack : e);
      try { ws.send(JSON.stringify({ t: 'err', code: 'server', text: 'Сервер офиса не ответил. Пробую подключиться ещё раз…' })); } catch (x) { /* закрыт */ }
      if (!session.uid) { try { ws.close(4011, 'server'); } catch (x) { /* уже закрыт */ } }
      return;
    }
    ws.serializeAttachment(session);
    this.deliver(ws, session, out);
    if (out.some((o) => o.to === 'self' && o.msg.t === 'err' && (o.msg.code === 'denied' || o.msg.code === 'auth') && !session.uid)) {
      try { ws.close(4003, 'denied'); } catch (e) { /* уже закрыт */ }
    }
  }

  async webSocketClose(ws) {
    const session = ws.deserializeAttachment() || {};
    if (!session.uid) return;
    this.deliver(ws, session, [{ to: 'others', msg: { t: 'leave', id: session.uid } }]);
  }

  webSocketError(ws) { return this.webSocketClose(ws); }

  deliver(ws, session, out) {
    const all = this.ctx.getWebSockets();
    for (const o of out) {
      const text = JSON.stringify(o.msg);
      for (const other of all) {
        const s = other === ws ? session : (other.deserializeAttachment() || {});
        const isSelf = other === ws;
        if (s.guest && MEMBER_ONLY.has(o.msg.t)) continue;
        const hit = (o.to === 'self' && isSelf) || (o.to === 'others' && !isSelf && s.uid) || (o.to === 'all' && s.uid)
          || (o.to === 'zone' && !isSelf && s.uid && (!s.g || s.g === o.g))
          || (o.to !== 'self' && o.to !== 'others' && o.to !== 'all' && o.to !== 'zone' && s.uid === o.to);
        if (hit) { try { other.send(text); } catch (e) { /* соединение закрыто */ } }
      }
    }
  }
}

/** Маршрут Worker: GET /city/<boardId> (WebSocket) → комната этого проекта */
export function cityRoute(request, env, url, origin) {
  const m = url.pathname.match(/^\/city\/([A-Za-z0-9_-]{1,128})$/);
  if (!m) return null;
  if (!env.CITY) return new Response('Город ещё не включён на сервере.', { status: 503 });
  if (request.headers.get('Upgrade') !== 'websocket') return new Response('Expected websocket', { status: 426 });
  if (!origin) return new Response('Forbidden', { status: 403 });
  const stub = env.CITY.get(env.CITY.idFromName(m[1]));
  const headers = new Headers(request.headers);
  headers.set('X-City-Board', m[1]);
  headers.delete('X-City-Arm'); // будильник созвонов будит только сам сервер
  return stub.fetch(new Request(request.url, { headers, method: 'GET' }));
}
