// Связь с комнатой города (WebSocket) и демо-режим без сервера.
// Экономно: подключаемся, только пока вкладка открыта и видна; движение шлём, только когда двигаемся.
const Econ = window.BlockoCityEcon;

export function connectRoom({ base, boardId, getToken, onMessage, onStatus }) {
  let ws = null;
  let closedByUs = false;
  let retry = 0;
  let timer = null;

  async function open() {
    closedByUs = false;
    if (!base) { onStatus('off', 'Адрес сервера не найден.'); return; }
    const url = base.replace(/^http/, 'ws') + '/city/' + encodeURIComponent(boardId);
    onStatus('connecting');
    try { ws = new WebSocket(url); } catch (e) { onStatus('off', 'Не удалось подключиться.'); return; }
    let welcomed = false;
    ws.onopen = async () => {
      try { ws.send(JSON.stringify({ t: 'hello', token: await getToken() })); } catch (e) { /* закрылось */ }
    };
    ws.onmessage = (ev) => {
      let m;
      try { m = JSON.parse(ev.data); } catch (e) { return; }
      if (m.t === 'welcome') { welcomed = true; retry = 0; onStatus('on'); }
      onMessage(m);
    };
    ws.onclose = () => {
      ws = null;
      if (closedByUs) return;
      onStatus('off', welcomed ? 'Связь прервалась, переподключаюсь…' : 'Онлайн-комната города пока не включена на сервере.');
      retry = Math.min(retry + 1, 6);
      clearTimeout(timer);
      timer = setTimeout(open, 2000 * retry * retry);
    };
  }

  return {
    open,
    close() { closedByUs = true; clearTimeout(timer); if (ws) ws.close(); ws = null; },
    send(msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); },
    get live() { return !!ws && ws.readyState === 1; },
  };
}

/**
 * Демо: та же экономика, что на сервере, но в браузере (localStorage).
 * Нужна, чтобы посмотреть город до включения сервера. Помечена «Демо» на экране.
 */
export function demoRoom({ onMessage }) {
  const KEY = 'blocko_city_demo_v1';
  const now = () => Date.now();
  let s;
  try { s = JSON.parse(localStorage.getItem(KEY)); } catch (e) { s = null; }
  if (!s) s = { spent: 0, business: 0, owned: {}, biz: null, bizSince: 0, nick: '', owners: { cafe: 'demo2', fuel: 'demo4' } };
  const work = { amount: 1240, tasks: 41 };
  const save = () => { try { localStorage.setItem(KEY, JSON.stringify(s)); } catch (e) { /* место кончилось */ } };
  const econ = () => ({
    ...Econ.account({ work: work.amount, business: s.business, spent: s.spent }), tasks: work.tasks, owned: s.owned, business: s.biz,
    pending: s.biz ? Econ.passiveIncome(s.biz, s.bizSince, now()) : 0,
  });
  const reply = (m) => setTimeout(() => onMessage(m), 60);
  const err = (code, text) => reply({ t: 'err', code, text });
  const charge = (price) => { if (econ().balance < price) return false; s.spent += price; return true; };

  return {
    open() {
      reply({
        t: 'welcome', you: 'me', name: s.nick || 'Вы', look: s.look || null, econ: econ(), owners: s.owners,
        players: [{ id: 'demo1', name: 'Аня (демо)', pos: { x: 6, z: 40, r: 0, m: 'walk' } }],
        homes: { demo3: { house: 'house', car: null, name: 'Олег' }, demo5: { house: 'hut', car: null, name: 'Ира' }, demo6: { house: 'cottage', car: null, name: 'Света' } },
        prefs: { noUrgent: !!s.noUrgent },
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
      if (msg.t === 'buy') {
        const item = Econ.ITEMS[msg.item];
        if (!item) return err('bad', 'Такого нет в продаже.');
        if (item.kind === 'house' && !s.owned.lot) return err('lot', 'Сначала купите участок.');
        if (item.kind === 'lot' && s.owned.lot) return err('have', 'Участок уже есть.');
        if (!charge(item.price)) return err('money', 'Не хватает блоков.');
        if (item.kind === 'look' || item.kind === 'desk') s.owned.items = Array.from(new Set([...(s.owned.items || []), msg.item]));
        else s.owned[item.kind] = item.kind === 'lot' ? true : msg.item;
        save();
        reply({ t: 'econ', econ: econ() });
        return reply({ t: 'owned', id: 'me', owned: s.owned });
      }
      if (msg.t === 'bizBuy') {
        const b = Econ.BUSINESSES[msg.type];
        if (!b) return err('bad', 'Такого бизнеса нет.');
        if (s.biz) return err('one', 'У героя может быть только один бизнес.');
        if (s.owners[msg.type]) return err('taken', 'Этот бизнес уже купил коллега.');
        if (!charge(b.price)) return err('money', 'Не хватает блоков.');
        s.biz = msg.type; s.bizSince = now(); s.owners[msg.type] = 'me';
        save();
        reply({ t: 'econ', econ: econ() });
        return reply({ t: 'biz', owners: s.owners });
      }
      if (msg.t === 'service') {
        const b = Econ.BUSINESSES[msg.biz];
        const sv = b && b.services[msg.service];
        if (!sv) return err('bad', 'Такой услуги нет.');
        if (!charge(sv.price)) return err('money', 'Не хватает блоков.');
        save();
        return reply({ t: 'econ', econ: econ(), bought: { biz: msg.biz, service: msg.service } });
      }
      if (msg.t === 'collect') {
        if (!s.biz) return err('bad', 'Бизнеса пока нет.');
        const got = Econ.passiveIncome(s.biz, s.bizSince, now());
        if (got > 0) { s.business += got; s.bizSince = now(); save(); }
        return reply({ t: 'econ', econ: econ(), collected: got });
      }
      if (msg.t === 'econ') return reply({ t: 'econ', econ: econ() });
    },
  };
}
