/* Мобильная панель доски. Работает поверх существующих действий, ничего не дублирует в данных. */
(function () {
  'use strict';
  const scroller = document.getElementById('mainScroll');
  const board = document.getElementById('board');
  if (!scroller || !board) return;

  const columns = () => [...board.querySelectorAll(':scope > .board-column')];
  // Колонка, которая сейчас ближе всего к левому краю экрана
  function current() {
    const left = scroller.getBoundingClientRect().left;
    let best = 0, dist = Infinity;
    columns().forEach((c, i) => {
      const d = Math.abs(c.getBoundingClientRect().left - left - 12);
      if (d < dist) { dist = d; best = i; }
    });
    return best;
  }

  const chips = document.createElement('div');
  chips.id = 'bmChips';
  scroller.parentElement.before(chips);

  // Назад — только в положении лёжа, когда шапки нет
  const back = document.createElement('a');
  back.id = 'bmBack';
  back.href = 'index.html';
  back.setAttribute('aria-label', 'К проектам');
  back.innerHTML = '<i data-lucide="arrow-left"></i>';

  // Вкладки проекта: глобальные переменные доски (board.html)
  const spaces = () => { try { return ((boardData && boardData.spaces) || []).filter((sp) => !window.BlockoCRMBoard || BlockoCRMBoard.visible(sp)); } catch (e) { return []; } };
  const spaceId = () => { try { return currentSpaceId; } catch (e) { return null; } };
  const canAddSpace = () => { const b = document.getElementById('addSpaceBtn'); return !!b && !b.classList.contains('hidden'); };

  const sheet = document.createElement('div');
  sheet.id = 'bmSheet';
  sheet.addEventListener('click', (e) => { if (e.target === sheet) sheet.classList.remove('open'); });
  document.body.append(sheet);
  function openSpaces() {
    const box = document.createElement('div');
    box.className = 'bm-sheet-box';
    const h = document.createElement('h3');
    h.textContent = 'Вкладки проекта';
    box.append(h);
    spaces().forEach((sp) => {
      const b = document.createElement('button');
      b.type = 'button';
      b.className = sp.id === spaceId() ? 'on' : '';
      b.textContent = sp.name || 'Без названия';
      b.addEventListener('click', () => { sheet.classList.remove('open'); window.switchSpace(sp.id); });
      box.append(b);
    });
    if (canAddSpace()) {
      const add = document.createElement('button');
      add.type = 'button';
      add.className = 'add';
      add.textContent = '+ Новая вкладка';
      add.addEventListener('click', () => { sheet.classList.remove('open'); window.addSpace(); });
      box.append(add);
    }
    sheet.replaceChildren(box);
    sheet.classList.add('open');
  }
  window.BlockoMobile = { spaces: openSpaces };

  const bar = document.createElement('nav');
  bar.id = 'bmBar';
  bar.setAttribute('aria-label', 'Действия на доске');
  const button = (id, icon, label, run) => {
    const b = document.createElement('button');
    b.type = 'button';
    b.id = id;
    b.innerHTML = `<i data-lucide="${icon}"></i><span>${label}</span>`;
    b.addEventListener('click', (e) => { e.stopPropagation(); run(); });
    bar.append(b);
    return b;
  };
  button('bmAddColumn', 'columns-3', 'Колонка', () => window.addColumn());
  button('bmChat', 'message-circle', 'Чат', () => window.toggleChat());
  button('bmAddTask', 'plus', 'Задача', () => {
    const col = columns()[current()];
    const add = col && col.querySelector('[data-action="editCard"]:not([data-card])');
    if (add) add.click(); else window.addColumn();
  });
  button('bmMenu', 'menu', 'Ещё', () => window.toggleMobileMenu());
  scroller.parentElement.after(bar);
  document.body.classList.add('bm-on');
  if (window.lucide) lucide.createIcons({ root: bar });

  function mark() {
    const i = current();
    [...chips.querySelectorAll('button:not(.bm-space)')].forEach((c, k) => {
      const on = k === i;
      if (on && !c.classList.contains('on')) chips.scrollTo({ left: c.offsetLeft - chips.clientWidth / 2 + c.offsetWidth / 2, behavior: 'smooth' });
      c.classList.toggle('on', on);
    });
  }

  function rebuild() {
    const list = spaces();
    const lead = [back];
    if (list.length > 1) {
      const cur = list.find((sp) => sp.id === spaceId()) || list[0];
      const s = document.createElement('button');
      s.type = 'button';
      s.className = 'bm-space';
      s.innerHTML = '<i data-lucide="layers"></i>';
      s.append(cur.name || 'Вкладка');
      s.addEventListener('click', (e) => { e.stopPropagation(); openSpaces(); });
      lead.push(s);
    }
    chips.replaceChildren(...lead, ...columns().map((col) => {
      const b = document.createElement('button');
      b.type = 'button';
      const title = col.querySelector('.col-handle h2, .col-handle h3, .col-handle span.font-semibold, .col-handle .truncate');
      const count = col.querySelectorAll('.card-item').length;
      b.textContent = `${title ? title.textContent.trim() : 'Колонка'} · ${count}`;
      b.addEventListener('click', (e) => { e.stopPropagation(); col.scrollIntoView({ behavior: 'smooth', inline: 'start', block: 'nearest' }); });
      return b;
    }));
    const add = document.getElementById('addColumnBtn');
    document.body.classList.toggle('bm-viewer', !!add && add.style.display === 'none');
    if (window.lucide) lucide.createIcons({ root: chips });
    mark();
  }

  new MutationObserver(rebuild).observe(board, { childList: true });
  let raf = 0;
  scroller.addEventListener('scroll', () => { cancelAnimationFrame(raf); raf = requestAnimationFrame(mark); }, { passive: true });

  // Точка непрочитанных на кнопке чата повторяет значок из шапки
  const badge = document.getElementById('chatBadge');
  if (badge) {
    const dot = document.createElement('span');
    dot.className = 'bm-dot';
    const sync = () => { if (badge.classList.contains('hidden')) dot.remove(); else document.getElementById('bmChat').append(dot); };
    new MutationObserver(sync).observe(badge, { attributes: true });
    sync();
  }
  // Листаете задачи вниз — шапка с названием уезжает, вверх — возвращается
  let lastTop = 0;
  document.addEventListener('scroll', (e) => {
    const el = e.target;
    if (!(el instanceof Element) || el === scroller || !board.contains(el)) return;
    const top = el.scrollTop;
    if (top > 40 && top > lastTop + 4) document.body.classList.add('bm-hide-head');
    else if (top < 10 || top < lastTop - 12) document.body.classList.remove('bm-hide-head');
    lastTop = top;
  }, { capture: true, passive: true });

  rebuild();
})();
