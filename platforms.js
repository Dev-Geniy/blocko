/* Секция «Где удобно, там и работайте» на экране входа:
   отмечает карточку для текущего устройства, подставляет размер файлов из релиза
   и запускает установку PWA. В программе для ПК секция не нужна. */
(function () {
  'use strict';
  const section = document.getElementById('platforms');
  if (!section) return;
  if (window.blockoDesktop) { section.remove(); return; }

  const ua = navigator.userAgent;
  const mobile = /Android|iPhone|iPad|iPod/i.test(ua) || (navigator.maxTouchPoints > 1 && /Macintosh/.test(ua));
  const mine = mobile || /Mac|CrOS/.test(ua) ? 'web' : /Windows/.test(ua) ? 'windows' : /Linux/.test(ua) ? 'linux' : 'web';
  const card = section.querySelector(`[data-platform="${mine}"]`);
  card.classList.add('border-blue-500', 'dark:border-blue-500', 'ring-1', 'ring-blue-500', 'shadow-lg', 'shadow-blue-500/10');
  card.classList.remove('border-gray-200', 'dark:border-gray-800');
  card.querySelector('.pf-badge').classList.remove('hidden');

  // Установка как приложение: системное окно, если браузер его даёт, иначе подсказка
  const install = document.getElementById('pfInstall');
  let prompt = null;
  window.addEventListener('beforeinstallprompt', (e) => { prompt = e; });
  install.addEventListener('click', async () => {
    if (prompt) {
      prompt.prompt();
      await prompt.userChoice.catch(() => {});
      prompt = null;
      return;
    }
    const hint = /iPhone|iPad|iPod|Macintosh/.test(ua) && /Safari/.test(ua) && !/Chrome|CriOS|Edg/.test(ua)
      ? 'Нажмите «Поделиться» → «На экран „Домой“».'
      : 'Откройте меню браузера (⋮) → «Установить приложение».';
    install.querySelector('span').textContent = hint;
  });

  // Размер файлов из последнего релиза
  fetch('https://api.github.com/repos/Dev-Geniy/blocko/releases/latest', { headers: { Accept: 'application/vnd.github+json' } })
    .then((r) => (r.ok ? r.json() : null))
    .then((rel) => {
      if (!rel || !Array.isArray(rel.assets)) return;
      section.querySelectorAll('[data-size]').forEach((el) => {
        const asset = rel.assets.find((a) => a.name.endsWith('.' + el.dataset.size));
        if (asset) el.textContent += ' · ' + Math.round(asset.size / 1048576) + ' МБ';
      });
    })
    .catch(() => {});
})();
