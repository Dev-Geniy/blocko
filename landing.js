/* Лендинг на экране входа: видео играет, только когда его видно (и не играет,
   если в системе включено «уменьшить движение»), год в подвале, без ссылок на скачивание в программе для ПК. */
(function () {
  'use strict';
  document.querySelectorAll('[data-year]').forEach((el) => { el.textContent = new Date().getFullYear(); });
  if (window.blockoDesktop) document.querySelectorAll('a[href="#platforms"]').forEach((a) => a.remove());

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
})();
