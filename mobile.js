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
    [...chips.children].forEach((c, k) => {
      const on = k === i;
      if (on && !c.classList.contains('on')) chips.scrollTo({ left: c.offsetLeft - chips.clientWidth / 2 + c.offsetWidth / 2, behavior: 'smooth' });
      c.classList.toggle('on', on);
    });
  }

  function rebuild() {
    chips.replaceChildren(...columns().map((col) => {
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
  rebuild();
})();
