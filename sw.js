// Service Worker Blocko Pro
//
// Страницы и скрипты сайта — «сначала сеть»: пользователь всегда получает свежую версию,
// а кэш нужен только для работы без интернета. Раньше ядро отдавалось из кэша
// (stale-while-revalidate), и после обновления сайта люди неделями видели старые файлы
// вперемешку с новыми.
const VERSION = 'v123';
const CORE_CACHE_NAME = `blocko-pro-core-${VERSION}`;
const MEDIA_CACHE_NAME = 'blocko-media-cache-v2';
// Библиотеки и шрифты с CDN: без них сайт и программа для ПК не открылись бы без интернета
const LIB_CACHE_NAME = 'blocko-libs-v1';
const LIB_HOSTS = ['cdn.tailwindcss.com', 'cdn.jsdelivr.net', 'unpkg.com', 'www.gstatic.com', 'fonts.googleapis.com', 'fonts.gstatic.com'];

const CORE_ASSETS = [
  './',
  './index.html',
  './board.html',
  './tasks-hub.js',
  './tools-hub.js',
  './embed.js',
  './crm.html',
  './crm.css',
  './crm-core.js',
  './crm-board.js',
  './crm-app.js',
  './page-modal.js',
  './mailings.html',
  './mailings.js',
  './mail-builder.js',
  './mono-widget.js',
  './archive.html',
  './calendar.html',
  './theme.js',
  './welcome.js',
  './templates.js',
  './board-start.js',
  './simple-mode.js',
  './assets/chernov.png',
  './platforms.js',
  './landing.js',
  './landing.css',
  './qrcode.js',
  './mobile.js',
  './bulk-select.js',
  './board-objects.js',
  './call-engine.js',
  './video-call.js',
  './direct-call.js',
  './status.js',
  './workday.js',
  './worktime.js',
  './board-objects.css',
  './image-markup.js',
  './welcome.css',
  './mobile.css',
  './config.js',
  './security.js',
  './copy-hint.js',
  './repeat.js',
  './api.js',
  './consent.js',
  './chat.js',
  './home.js',
  './first-steps.js',
  './reminders.js',
  './claude-connect.js',
  './claude-banner.js',
  './claude-bridge.js',
  './project-menu.js',
  './quick-search.js',
  './project-look.js',
  './company-profile.js',
  './ui.css',
  './billing.js',
  './newyear-gift.js',
  './billing.html',
  './trainings.js',
  './training-frame.js',
  './i18n.js?v=6',
  './i18n/en.js?v=6',
  './i18n/uk.js?v=6',
  './manifest.json'
];

const IMGBB_URL_PATTERN = /^https:\/\/i\.ibb\.co\//;
const MEDIA_CACHE_LIMIT = 300;

self.addEventListener('install', (e) => {
  self.skipWaiting();
  e.waitUntil(
    caches.open(CORE_CACHE_NAME)
      // Один отсутствующий файл не должен ломать установку всего воркера
      .then((cache) => Promise.all(CORE_ASSETS.map((url) => cache.add(url).catch(() => null))))
  );
});

self.addEventListener('activate', (e) => {
  e.waitUntil(
    caches.keys()
      .then((names) => Promise.all(names.map((name) => {
        if (name !== CORE_CACHE_NAME && name !== MEDIA_CACHE_NAME && name !== LIB_CACHE_NAME) return caches.delete(name);
        return null;
      })))
      .then(() => self.clients.claim())
  );
});

async function trimCache(cacheName, maxItems) {
  const cache = await caches.open(cacheName);
  const keys = await cache.keys();
  for (let i = 0; i < keys.length - maxItems; i++) await cache.delete(keys[i]);
}

self.addEventListener('fetch', (e) => {
  const req = e.request;
  if (req.method !== 'GET') return;
  const url = new URL(req.url);

  // Картинки ImgBB: «сначала кэш», они не меняются
  if (IMGBB_URL_PATTERN.test(req.url)) {
    e.respondWith(
      caches.match(req).then((cached) => cached || fetch(req).then((res) => {
        if (res && (res.status === 200 || res.type === 'opaque')) {
          const copy = res.clone();
          caches.open(MEDIA_CACHE_NAME)
            .then((cache) => cache.put(req, copy))
            .then(() => trimCache(MEDIA_CACHE_NAME, MEDIA_CACHE_LIMIT));
        }
        return res;
      }).catch(() => cached))
    );
    return;
  }

  // CDN: «сначала сеть», при офлайне — сохранённая копия
  if (LIB_HOSTS.includes(url.hostname)) {
    e.respondWith(
      fetch(req).then((res) => {
        if (res && (res.ok || res.type === 'opaque' || res.type === 'opaqueredirect')) {
          const copy = res.clone();
          caches.open(LIB_CACHE_NAME).then((cache) => cache.put(req, copy)).catch(() => {});
        }
        return res;
      }).catch(async () => (await caches.match(req)) || Response.error())
    );
    return;
  }

  // Остальные чужие домены (база, аналитика) не трогаем
  if (url.origin !== self.location.origin) return;

  // Свои файлы: «сначала сеть», при офлайне — из кэша
  e.respondWith(
    fetch(req).then((res) => {
      if (res && res.status === 200 && res.type === 'basic') {
        const copy = res.clone();
        caches.open(CORE_CACHE_NAME).then((cache) => cache.put(req, copy));
      }
      return res;
    }).catch(async () => {
      const cached = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
      if (cached) return cached;
      if (req.mode === 'navigate') return caches.match('./index.html');
      return Response.error();
    })
  );
});

// Пуш с сервера: напоминание о сроках задач (worker/src/reminders.js)
self.addEventListener('push', (event) => {
  let d = {};
  try { d = event.data ? event.data.json() : {}; } catch (e) { d = { body: event.data ? event.data.text() : '' }; }
  const title = String(d.title || 'Blocko');
  event.waitUntil(self.registration.showNotification(title, {
    body: String(d.body || ''),
    icon: './assets/icon-192.png',
    badge: './assets/icon-192.png',
    tag: String(d.tag || 'blocko-reminder'),
    renotify: true,
    // Зовут на созвон: уведомление не исчезает само, пока человек не ответит
    requireInteraction: d.type === 'call',
    // «Не беспокоить»: показываем без звука и вибрации
    silent: d.silent === true,
    data: { type: String(d.type || 'reminder'), url: String(d.url || './') },
  }));
});

// Нажатие на уведомление (новое сообщение в чате, дедлайн задачи):
// открываем уже открытую вкладку доски или новую, и сразу показываем чат
self.addEventListener('notificationclick', (event) => {
  event.notification.close();
  const data = event.notification.data || {};
  const target = new URL(data.url || './', self.registration.scope).href;
  event.waitUntil((async () => {
    const windows = await self.clients.matchAll({ type: 'window', includeUncontrolled: true });
    if (data.type === 'dm') {
      // Личное сообщение: открываем диалог на главной (или в любой открытой вкладке сайта)
      const home = windows.find((w) => { try { return /(^|\/)(index\.html)?$/.test(new URL(w.url).pathname); } catch (e) { return false; } });
      if (home) { await home.focus(); home.postMessage({ type: 'blocko-open-dm', threadId: data.threadId }); return; }
      if (self.clients.openWindow) await self.clients.openWindow(target);
      return;
    }
    if (data.type === 'call' && /[?&]dcall=/.test(target)) {
      // Звонок 1 на 1: карточка «Принять» уже есть на любой открытой странице Blocko
      const page = windows.find((w) => { try { return /(^|\/)(index\.html|board\.html|city\.html)?$/.test(new URL(w.url).pathname); } catch (e) { return false; } });
      if (page) { await page.focus(); return; }
      if (self.clients.openWindow) await self.clients.openWindow(target);
      return;
    }
    if (data.type === 'call') {
      // Зовут на созвон: вкладка этого проекта уже открыта — открываем в ней проверку камеры,
      // иначе новая вкладка (board.html?b=…&call=1 сама откроет окно созвона)
      let callBoard = null;
      try { callBoard = new URL(target).searchParams.get('b'); } catch (e) { /* ignore */ }
      const tab = callBoard && windows.find((w) => { try { return new URL(w.url).searchParams.get('b') === callBoard; } catch (e) { return false; } });
      if (tab) { await tab.focus(); tab.postMessage({ type: 'blocko-open-call', boardId: callBoard }); return; }
      if (self.clients.openWindow) await self.clients.openWindow(target);
      return;
    }
    if (data.type === 'reminder' || data.type === 'review' || data.type === 'mention' || data.type === 'trial') {
      // Напоминание о сроках, задача на проверке, упоминание: открываем задачу в уже открытой вкладке сайта или в новой
      const win = windows.find((w) => w.focused) || windows[0];
      if (win && win.navigate) { try { await win.focus(); await win.navigate(target); return; } catch (e) { /* чужая вкладка */ } }
      if (self.clients.openWindow) await self.clients.openWindow(target);
      return;
    }
    const sameBoard = data.boardId
      ? windows.find((w) => { try { return new URL(w.url).searchParams.get('b') === data.boardId; } catch (e) { return false; } })
      : windows[0];
    if (sameBoard) {
      await sameBoard.focus();
      if (data.type === 'chat') sameBoard.postMessage({ type: 'blocko-open-chat', boardId: data.boardId });
      return;
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
