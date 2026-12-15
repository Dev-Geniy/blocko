# Blocko API (Cloudflare Worker)

Небольшой сервер на бесплатном тарифе Cloudflare для операций, которые нельзя доверить браузеру.

- `src/index.js` — приём запросов, CORS, проверка входа (Firebase ID-токен).
- `src/handlers.js` — вход на доску, пароли досок, файлы чата, удаление проекта.
- `src/firestore.js` — доступ к Firestore через REST от имени сервисного аккаунта.
- `src/oauth.js` — вход Claude в Blocko (OAuth 2.1 + PKCE): `/.well-known/oauth-*`, `/oauth/register`, `/oauth/authorize`, `/oauth/token`, операции `claudeRequestInfo`, `approveClaudeConnection`, `listClaudeConnections`, `revokeClaudeConnection`.
- `src/mcp.js`, `src/tools.js` — сервер MCP для Claude: `POST /mcp`, инструменты для досок, вкладок, колонок и карточек.

## Подключение Claude

Адрес для пользователей: `<адрес Worker>/mcp` (показывается в Blocko: профиль → Claude).
Страница согласия — `connect-claude.html` на сайте (`SITE_URL`, по умолчанию `https://blocko.cloud`).
Коллекции Firestore (только сервер): `oauth_clients`, `oauth_requests`, `oauth_codes`, `oauth_grants`.
Хранятся только SHA-256 хэши токенов.
Офлайн-доски: `src/bridge.js` + `claude-bridge.js` на сайте (задания в `users/{uid}/bridge_jobs`, отметки открытых досок в `users/{uid}/bridge_boards`), проект: `docs/superpowers/specs/2026-12-08-offline-bridge-design.md`. Блокировка аккаунта отзывает все подключения.
Проект: `docs/superpowers/specs/2026-12-08-claude-connector-design.md`.
CRM для Claude: `src/crm-tools.js` — `list_crms`, `find_crm_clients`, `add_crm_client` (права как в `firestore.rules`, дубли по телефону и email, вебхук «новый клиент»).

Тесты: `npm test` (Node 20+, без установки зависимостей).
Деплой: GitHub → Actions → «Деплой API (Cloudflare)» → Run workflow. Подробно — `DEPLOY.md`.

## Заявки с сайтов в CRM

`POST /lead/<ключ>` — открытый адрес приёма заявок одной CRM (CORS `*`, без входа: ключ и есть пропуск).
Принимает JSON, обычную HTML-форму и `text/plain` с JSON (`navigator.sendBeacon`).
Поля узнаются по смыслу: `name` / `first_name` + `last_name`, `phone` / `tel`, `email`, `company`, `telegram`,
`amount` / `budget`, `message` / `comment`, `source`; остальные поля попадают в заметку клиента.
Скрытое поле `_gotcha` — ловушка для ботов. Не больше 120 заявок в час на одну CRM.
Поле `_redirect` — куда вернуть человека после HTML-формы (только на тот же сайт, откуда форма).
Проверочный запрос Tilda `test=test` получает ответ `ok` без создания клиента.
Ответственный получает сообщение о новой и повторной заявке туда же, куда напоминания о сроках
(пуш, письмо, Telegram — что он сам включил). Выключается правилом `notify: false`.

Ключ включает, выключает и меняет администратор CRM (`crmLeadsGet`, `crmLeadsSave`).
Данные только на сервере: `crm_leads/{boardId}__{crmId}` и `lead_keys/{sha256(ключа)}`.

## Вебхуки CRM (исходящие)

Администратор CRM задаёт адрес (`crmHookSave { url }`, только публичный https) — и Blocko сам отправляет туда POST JSON:
`client.created`, `client.stage_changed`, `client.won`, `client.lost` (и `test` из `crmHookTest`).
Заголовки: `X-Blocko-Event`, `X-Blocko-Timestamp`, `X-Blocko-Signature: sha256=<HMAC-SHA256(секрет, "<timestamp>.<тело>")>`.
Сайт после записи клиента зовёт `crmHookFire`; сервер сам сравнивает этап с последним отправленным
(`crm_hook_marks/…`) и шлёт событие один раз. Заявка с сайта отправляет `client.created` сразу.
Настройки только на сервере (`crm_hooks/{boardId}__{crmId}`), в документе CRM — `modules.hooks`. Не больше 1000 событий в час.
