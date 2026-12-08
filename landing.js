/* Лендинг на экране входа: видео играет, только когда его видно (и не играет,
   если в системе включено «уменьшить движение»), год в подвале, без ссылок на скачивание в программе для ПК. */
(function () {
  'use strict';
  document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });
  if (window.blockoDesktop) document.querySelectorAll('a[href="#platforms"], [data-desktop-dl]').forEach((a) => a.remove());

  marquee();

  const video = document.getElementById('lpVideo');
  if (!video) return;
  const still = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  if (still) { video.controls = true; return; }
  if (!('IntersectionObserver' in window)) { video.autoplay = true; return; }
  new IntersectionObserver((entries) => {
    entries.forEach((e) => {
      if (e.isIntersecting) video.play().catch(() => { video.controls = true; });
      else video.pause();
    });
  }, { threshold: 0.35 }).observe(video);

  // Лента «Что внутри»: копия набора для бесконечного круга, скорость не зависит от ширины экрана
  function marquee() {
    const box = document.querySelector('.lp-marquee');
    if (!box) return;
    const track = box.querySelector('.lp-track');
    [...track.children].forEach((li) => {
      const copy = li.cloneNode(true);
      copy.dataset.clone = '';
      copy.setAttribute('aria-hidden', 'true');
      copy.querySelectorAll('img').forEach((img) => { img.alt = ''; });
      track.append(copy);
    });
    const SPEED = 90; // пикселей в секунду
    // Ширину знаем только когда экран входа показан, поэтому пересчитываем при каждом изменении размера
    const fit = () => {
      const half = track.scrollWidth / 2;
      if (half > 0) box.style.setProperty('--lp-dur', (half / SPEED).toFixed(1) + 's');
    };
    if ('ResizeObserver' in window) new ResizeObserver(fit).observe(track); else addEventListener('resize', fit);
    fit();

    // Пауза по кнопке; вне экрана и на скрытой вкладке лента не крутится
    const btn = document.getElementById('lpMarqueeToggle');
    let userPaused = false, visible = true;
    const apply = () => box.classList.toggle('is-paused', userPaused || !visible || document.hidden);
    btn.addEventListener('click', () => {
      userPaused = !userPaused;
      btn.setAttribute('aria-pressed', String(userPaused));
      btn.querySelector('span').textContent = userPaused ? 'Дальше' : 'Пауза';
      btn.querySelector('svg, i').outerHTML = `<i data-lucide="${userPaused ? 'play' : 'pause'}" class="w-4 h-4"></i>`;
      if (window.lucide) lucide.createIcons({ root: btn });
      apply();
    });
    document.addEventListener('visibilitychange', apply);
    if ('IntersectionObserver' in window) new IntersectionObserver(([e]) => { visible = e.isIntersecting; apply(); }).observe(box);
    if (window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches) btn.hidden = true;
  }
})();


// Счётчик акции «первые 100 команд» (public/promo читается без входа)
(function () {
  const count = document.getElementById('lpPromoCount');
  const bar = document.getElementById('lpPromoBar');
  if (!count || !window.firebase || !firebase.firestore) return;
  firebase.firestore().collection('public').doc('promo').get().then((d) => {
    const reserved = Math.min(100, d.exists ? Number(d.data().reserved) || 0 : 0);
    count.textContent = `${reserved} из 100`;
    if (bar) bar.style.width = `${reserved ? Math.max(3, reserved) : 0}%`;
  }).catch(() => {});
})();

// Таймер акции на лендинге
(function () {
  const el = document.getElementById('lpPromoTimer');
  if (!el) return;
  const ends = Date.parse('2027-01-01T00:00:00+02:00');
  const pad = (n) => String(n).padStart(2, '0');
  const tick = () => {
    const left = Math.max(0, ends - Date.now());
    if (!left) { el.textContent = 'Акция завершилась'; return clearInterval(t); }
    el.querySelector('[data-t="d"]').textContent = Math.floor(left / 864e5);
    el.querySelector('[data-t="h"]').textContent = pad(Math.floor(left / 36e5) % 24);
    el.querySelector('[data-t="m"]').textContent = pad(Math.floor(left / 6e4) % 60);
    el.querySelector('[data-t="s"]').textContent = pad(Math.floor(left / 1e3) % 60);
  };
  const t = setInterval(tick, 1000);
  tick();
})();
