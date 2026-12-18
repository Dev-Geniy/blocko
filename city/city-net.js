// Связь с комнатой офиса (WebSocket) и демо-режим без сервера.
// Экономно: подключаемся, только пока вкладка открыта и видна; движение шлём, только когда двигаемся.
export function connectRoom({ base, boardId, getToken, onMessage, onStatus }) {
  let ws = null;
  let closedByUs = false;
  let retry = 0;
  let timer = null;
  let stuck = null;

  async function open() {
    closedByUs = false;
    if (!base) { onStatus('off', 'Адрес сервера не найден.'); return; }
    const url = base.replace(/^http/, 'ws') + '/city/' + encodeURIComponent(boardId);
    onStatus('connecting');
    try { ws = new WebSocket(url); } catch (e) { onStatus('off', 'Не удалось подключиться.'); return; }
    let welcomed = false;
    let lastErr = '';
    const sock = ws;
    // вход завис (сервер молчит): закрываем и пробуем снова, а не висим на «Подключаюсь…»
    clearTimeout(stuck);
    stuck = setTimeout(() => { if (!welcomed && ws === sock) try { sock.close(); } catch (e) { /* уже закрыт */ } }, 15000);
    ws.onopen = async () => {
      try { ws.send(JSON.stringify({ t: 'hello', token: await getToken() })); } catch (e) { /* закрылось */ }
    };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.t === 'welcome') { welcomed = true; retry = 0; clearTimeout(stuck); onStatus('on'); }
      if (m.t === 'err' && !welcomed) lastErr = String(m.text || '');
      onMessage(m);
    };
    ws.onclose = () => {
      if (ws !== sock) return;
      ws = null;
      clearTimeout(stuck);
      if (closedByUs) return;
      onStatus('off', welcomed ? 'Связь прервалась, переподключаюсь…' : (lastErr || 'Не получилось подключиться к онлайн-комнате офиса. Пробую ещё раз…'));
      retry = Math.min(retry + 1, 6);
      clearTimeout(timer);
      timer = setTimeout(open, 2000 * retry * retry);
    };
  }

  return {
    open,
    close() { closedByUs = true; clearTimeout(timer); clearTimeout(stuck); if (ws) ws.close(); ws = null; },
    send(msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); },
    get live() { return !!ws && ws.readyState === 1; },
  };
}

/**
 * Демо: офис без сервера, данные героя — в браузере (localStorage).
 * Нужна, чтобы посмотреть офис до включения сервера. Помечена «Демо» на экране.
 */
export function demoRoom({ onMessage }) {
  const KEY = 'blocko_office_demo_v1';
  let s;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) { s = null; }
  if (!s || typeof s !== 'object') s = { nick: '', look: null, noUrgent: false };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* место кончилось */ } };
  const reply = (m) => setTimeout(() => onMessage(m), 60);
  const err = (code, text) => reply({ t: 'err', code, text });

  return {
    open() {
      reply({
        t: 'welcome', you: 'me', name: s.nick || 'Вы', look: s.look || null, prefs: { noUrgent: !!s.noUrgent },
        // Олег сейчас в офисе сам: гуляет у входа в бизнес-центр
        players: [{ id: 'demo3', name: (window.blockoDemoName ? window.blockoDemoName('Олег') : 'Олег'), pos: { x: 5, z: 28, r: Math.PI, l: 0 } }],
      });
    },
    close() {},
    get live() { return true; },
    send(msg) {
      if (msg.t === 'pos') return;
      if (msg.t === 'urgent') return String(msg.text || '').trim() ? reply({ t: 'urgentOk', to: msg.to, left: 9 }) : err('bad', 'Напишите текст сообщения.');
      if (msg.t === 'urgentOff') { s.noUrgent = !!msg.off; save(); return reply({ t: 'prefs', noUrgent: s.noUrgent }); }
      if (msg.t === 'look') {
        const L = window.BlockoCityLook;
        if (!Array.isArray(msg.look) || msg.look.length !== L.PARTS.length) return err('bad', 'Не получилось сохранить внешность.');
        s.look = L.normLook(msg.look, 'me'); save();
        return reply({ t: 'look', id: 'me', look: s.look });
      }
      if (msg.t === 'name') { s.nick = String(msg.name || '').trim().slice(0, 24); save(); return reply({ t: 'name', id: 'me', name: s.nick || 'Вы' }); }
    },
  };
}
