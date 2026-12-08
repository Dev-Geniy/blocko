/* Мост Claude ↔ офлайн-доска (local_…).
   Пока офлайн-доска открыта и на ней включён переключатель «Claude», эта вкладка
   выполняет задания Claude только для ЭТОГО проекта: присылает снимок доски и применяет изменения.
   Задания: users/{uid}/bridge_jobs (пишет сервер), отметка «доска открыта»: users/{uid}/bridge_boards/{boardId}.
   Чистые функции snapshotOf/applyOps проверяются тестами (tests/bridge.test.js, worker/test/bridge.test.js). */
(function (root) {
  'use strict';

  // ---------- чистые функции: формат офлайн-доски ↔ формат инструментов Claude ----------
  const copy = (v) => JSON.parse(JSON.stringify(v));

  /** Офлайн-доска (карточки внутри колонок) → { board, cards[] } как у облачной доски. Пароль не отдаём. */
  function snapshotOf(local) {
    const b = copy(local || {});
    const columns = Array.isArray(b.columns) ? b.columns : [];
    const cards = [];
    columns.forEach((col) => (Array.isArray(col.cards) ? col.cards : []).forEach((card, i) => {
      cards.push({ ...card, id: String(card.id), columnId: String(col.id), order: i });
    }));
    delete b.password;
    delete b.hasPassword;
    b.columns = columns.map((col) => { const c = { ...col }; delete c.cards; return c; });
    return { board: b, cards };
  }

  /** Применяет операции Claude к офлайн-доске и возвращает новую доску */
  function applyOps(local, ops) {
    const b = copy(local || {});
    b.columns = Array.isArray(b.columns) ? b.columns : [];
    b.columns.forEach((col) => { col.cards = (Array.isArray(col.cards) ? col.cards : []).map((c, i) => ({ ...c, order: i })); });
    const findCol = (id) => b.columns.find((c) => String(c.id) === String(id));
    const locate = (id) => {
      for (const col of b.columns) { const i = col.cards.findIndex((c) => String(c.id) === String(id)); if (i >= 0) return { col, i }; }
      return null;
    };
    const touched = new Set();
    for (const op of Array.isArray(ops) ? ops : []) {
      if (!op || typeof op !== 'object' || !op.fields || typeof op.fields !== 'object') throw new Error('Некорректная операция');
      if (op.op === 'board') {
        const f = { ...op.fields };
        if (Array.isArray(f.columns)) {
          // Колонки приходят без карточек: карточки существующих колонок сохраняем
          b.columns = f.columns.map((nc) => { const old = findCol(nc.id); return { ...nc, cards: old ? old.cards : [] }; });
          delete f.columns;
        }
        ['password', 'hasPassword', 'owner', 'id'].forEach((k) => delete f[k]);
        Object.assign(b, f);
      } else if (op.op === 'card') {
        const id = String(op.id);
        const at = locate(id);
        if (op.create) {
          if (at) throw new Error('Карточка уже существует');
          const col = findCol(op.fields.columnId);
          if (!col) throw new Error('Колонка не найдена');
          col.cards.push({ ...op.fields, id });
          touched.add(col);
          continue;
        }
        if (!at) throw new Error('Карточка не найдена');
        const card = { ...at.col.cards[at.i], ...op.fields, id: at.col.cards[at.i].id };
        if (op.fields.columnId !== undefined && String(op.fields.columnId) !== String(at.col.id)) {
          const to = findCol(op.fields.columnId);
          if (!to) throw new Error('Колонка не найдена');
          at.col.cards.splice(at.i, 1);
          to.cards.push(card);
          touched.add(to); touched.add(at.col);
        } else {
          at.col.cards[at.i] = card;
          if (op.fields.order !== undefined) touched.add(at.col);
        }
      } else {
        throw new Error('Неизвестная операция');
      }
    }
    touched.forEach((col) => col.cards.sort((x, y) => (Number(x.order) || 0) - (Number(y.order) || 0)));
    return b;
  }

  root.BlockoBridgeOps = { snapshotOf, applyOps };

  // ---------- работа на странице доски ----------
  if (typeof document === 'undefined' || !root.firebase) return;

  const HEARTBEAT_MS = 30000;
  const TAB = Math.random().toString(36).slice(2, 10);
  const KEY_ON = (id) => 'blocko_bridge_on_' + id;
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} },
    del(k) { try { localStorage.removeItem(k); } catch (e) {} },
  };

  let user = null, boardId = null, unsub = null, beat = null, chip = null;
  const busy = new Set();

  const isOn = () => boardId && store.get(KEY_ON(boardId)) === '1';
  const userRef = () => firebase.firestore().collection('users').doc(user.uid);
  const readLocal = () => { try { return (JSON.parse(localStorage.getItem('blocko_local_boards')) || {})[boardId] || null; } catch (e) { return null; } };
  function writeLocal(next) {
    const all = JSON.parse(localStorage.getItem('blocko_local_boards')) || {};
    if (!all[boardId]) throw new Error('Доска удалена с устройства');
    all[boardId] = { ...next, password: all[boardId].password };
    if (!all[boardId].password) delete all[boardId].password;
    localStorage.setItem('blocko_local_boards', JSON.stringify(all));
    if (typeof root.reloadLocalBoardFromStorage === 'function') root.reloadLocalBoardFromStorage();
  }

  async function handle(doc) {
    const job = doc.data();
    if (job.status !== 'pending' || job.boardId !== boardId || !(job.expiresAt > Date.now()) || busy.has(doc.id) || !isOn()) return;
    busy.add(doc.id);
    try {
      // Захват: задание выполняет только одна вкладка
      const mine = await firebase.firestore().runTransaction(async (tx) => {
        const cur = await tx.get(doc.ref);
        if (!cur.exists || cur.data().status !== 'pending') return false;
        tx.update(doc.ref, { status: 'working', claimedBy: TAB, claimedAt: Date.now() });
        return true;
      });
      if (!mine) return;
      let result;
      try {
        const local = readLocal();
        if (!local) throw new Error('Доска не найдена на этом устройстве');
        if (job.kind === 'snapshot') {
          result = snapshotOf(local);
        } else if (job.kind === 'apply') {
          const payload = JSON.parse(job.payload || 'null') || {};
          writeLocal(applyOps(local, payload.ops));
          result = { ok: true };
          flash('Claude изменил доску');
        } else {
          throw new Error('Неизвестное задание');
        }
        const text = JSON.stringify(result);
        if (text.length > 900000) throw new Error('Доска слишком большая для передачи (больше 900 КБ)');
        await doc.ref.update({ status: 'done', result: text, doneAt: Date.now() });
      } catch (e) {
        await doc.ref.update({ status: 'error', error: String((e && e.message) || e).slice(0, 300), doneAt: Date.now() }).catch(() => {});
      }
    } catch (e) {
      console.warn('[bridge]', e);
    } finally {
      busy.delete(doc.id);
    }
  }

  function heartbeat() {
    const local = readLocal();
    if (!user || !local || !isOn()) return;
    userRef().collection('bridge_boards').doc(boardId).set({
      title: String(local.title || 'Офлайн-доска').slice(0, 200), lastSeen: Date.now(),
      device: root.blockoDesktop ? 'Программа Blocko' : 'Браузер', tab: TAB,
    }).catch((e) => console.warn('[bridge] heartbeat', e));
  }

  function start() {
    if (unsub || !user || !isOn()) return;
    heartbeat();
    beat = setInterval(heartbeat, HEARTBEAT_MS);
    unsub = userRef().collection('bridge_jobs').where('boardId', '==', boardId)
      .onSnapshot((snap) => snap.docs.forEach(handle), (e) => console.warn('[bridge] jobs', e));
    renderChip();
  }
  function stop(clear) {
    if (unsub) { unsub(); unsub = null; }
    if (beat) { clearInterval(beat); beat = null; }
    if (clear && user && boardId) userRef().collection('bridge_boards').doc(boardId).delete().catch(() => {});
    renderChip();
  }

  // ---------- переключатель на доске ----------
  function flash(text) {
    if (typeof root.showSystemToast === 'function') root.showSystemToast('Claude', text, 'sparkles', 'text-orange-500', 'bg-orange-50 dark:bg-orange-900/30');
  }
  function renderChip() {
    if (!chip) return;
    const on = isOn() && !!unsub;
    chip.dataset.on = on ? '1' : '0';
    chip.querySelector('b').textContent = on ? 'вкл' : 'выкл';
    chip.title = on
      ? 'Claude может читать и менять эту офлайн-доску, пока она открыта. Нажмите, чтобы выключить.'
      : 'Разрешить Claude работать с этой офлайн-доской, пока она открыта на этом устройстве';
  }
  function toggle() {
    if (!user) { flash('Войдите в аккаунт Blocko, чтобы подключить Claude.'); return; }
    if (isOn()) { store.del(KEY_ON(boardId)); stop(true); flash('Доступ Claude к офлайн-доске выключен.'); return; }
    const ok = root.confirm('Разрешить Claude работать с этой офлайн-доской?\n\n'
      + '• Только пока она открыта на этом устройстве и есть интернет.\n'
      + '• Только этот проект: другие офлайн-доски закрыты.\n'
      + '• На время запроса данные доски проходят через сервер Blocko и сразу удаляются. Пароль доски не передаётся.\n\n'
      + 'Выключить можно в любой момент этой же кнопкой.');
    if (!ok) return;
    store.set(KEY_ON(boardId), '1');
    start();
    flash('Готово: Claude видит эту доску, пока она открыта.');
  }
  function mountChip() {
    const style = document.createElement('style');
    style.textContent = '#claudeBridgeChip{position:fixed;left:12px;bottom:72px;z-index:59;display:flex;align-items:center;gap:6px;height:32px;padding:0 12px;border-radius:999px;border:1px solid rgba(148,163,184,.35);background:rgba(255,255,255,.92);color:#334155;font:600 12px system-ui,-apple-system,Segoe UI,sans-serif;cursor:pointer;box-shadow:0 4px 14px rgba(0,0,0,.08)}'
      + '.dark #claudeBridgeChip{background:rgba(17,24,39,.92);color:#e2e8f0;border-color:rgba(71,85,105,.6)}'
      + '#claudeBridgeChip[data-on="1"]{border-color:#d97757;color:#d97757}'
      + '#claudeBridgeChip i{font-style:normal;color:#d97757}'
      + 'body.bm-on #claudeBridgeChip{bottom:calc(124px + env(safe-area-inset-bottom))}';
    document.head.appendChild(style);
    chip = document.createElement('button');
    chip.type = 'button';
    chip.id = 'claudeBridgeChip';
    chip.innerHTML = '<i>✦</i> Claude: <b>выкл</b>';
    chip.onclick = toggle;
    document.body.appendChild(chip);
    renderChip();
  }

  function init() {
    const id = new URLSearchParams(location.search).get('b') || '';
    if (!/^local_[A-Za-z0-9_-]{1,120}$/.test(id)) return; // облачные доски и так обновляются сразу
    boardId = id;
    mountChip();
    firebase.auth().onAuthStateChanged((u) => {
      if (user && (!u || u.uid !== user.uid)) stop(false);
      user = u && !u.isAnonymous ? u : null;
      if (user) start(); else renderChip();
    });
    // Включили или выключили в другой вкладке
    root.addEventListener('storage', (e) => {
      if (e.key !== KEY_ON(boardId)) return;
      if (isOn()) start(); else stop(false);
    });
    root.addEventListener('online', () => { if (isOn()) { stop(false); start(); } });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})(typeof window !== 'undefined' ? window : globalThis);
