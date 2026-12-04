# Blocko API (Cloudflare Worker)

Небольшой сервер на бесплатном тарифе Cloudflare для операций, которые нельзя доверить браузеру.

- `src/index.js` — приём запросов, CORS, проверка входа (Firebase ID-токен).
- `src/handlers.js` — вход на доску, пароли досок, файлы чата, удаление проекта.
- `src/firestore.js` — доступ к Firestore через REST от имени сервисного аккаунта.

Тесты: `npm test` (Node 20+, без установки зависимостей).
Деплой: GitHub → Actions → «Деплой API (Cloudflare)» → Run workflow. Подробно — `DEPLOY.md`.
