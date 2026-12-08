# Подключение Claude к Blocko — план работ

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development (recommended) or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** пользователь подключает свой Claude к аккаунту Blocko по адресу `<worker>/mcp` и управляет облачными досками перепиской.

**Architecture:** в существующий Cloudflare Worker добавляются OAuth 2.1 (PKCE, DCR + CIMD) и MCP-сервер (JSON-RPC по Streamable HTTP, без сессий). Страница согласия `connect-claude.html` на сайте входит через Firebase и вызывает операцию Worker. Данные — Firestore через сервисный аккаунт, права повторяют `firestore.rules`.

**Tech Stack:** Cloudflare Workers, Firestore REST, Node `node:test`, без зависимостей. Сайт — статический HTML + Firebase compat SDK.

**Spec:** `docs/superpowers/specs/2026-12-08-claude-connector-design.md`

## Global Constraints

- Никаких npm-зависимостей в `worker/`.
- Код и доступ: токен доступа 1 час, токен обновления 30 дней (продлевается), код авторизации 5 минут, запрос авторизации 10 минут; храним только SHA-256 хэши.
- Лимит: 60 вызовов `/mcp` в минуту на подключение (в памяти изолята).
- `lastUsed` подключения пишется не чаще раза в 10 минут.
- Поиск и сроки: не больше 30 проектов и 500 карточек на проект.
- Удаления нет: только `archived: true`.
- Изменённые Claude карточки: `via: 'claude'`; журнал (если `isActivityEnabled === true`) с текстом «… (через Claude)».
- Офлайн-доски недоступны.

## Review Focus

- Доска с паролем без свежей разблокировки — ни чтения, ни записи.
- Читатель (`viewer`) пытается изменить карточку — отказ с понятным текстом.
- Повторное использование кода авторизации и неверный `code_verifier` — `invalid_grant`.
- Отозванное подключение и заблокированный пользователь — 401/403 на любой вызов.
- Чужой `redirect_uri` в `/oauth/authorize` — страница ошибки, без перенаправления.

---

### Task 1: Чтение подколлекций

**Files:** Modify `worker/src/firestore.js` (класс `FirestoreRest`), `worker/test/fake-google.js` (GET коллекции отдаёт `fields`).

**Produces:** `db.listDocs(collectionPath: string, max = 500): Promise<{id: string, data: object}[]>` — постранично (`pageSize=300`, `nextPageToken`).

- [ ] Тест в `test/mcp.test.js` через инструменты (Task 3); отдельно — нет.

### Task 2: OAuth

**Files:** Create `worker/src/oauth.js`, `worker/test/oauth.test.js`; Modify `worker/src/index.js` (маршруты до разбора `POST /<операция>`), `worker/src/handlers.js` (новые операции, отзыв при блокировке).

**Produces:**
- `handleOAuth(request, env, deps): Promise<Response|null>` — обслуживает `GET /.well-known/oauth-protected-resource[/mcp]`, `GET /.well-known/oauth-authorization-server`, `POST /oauth/register`, `GET /oauth/authorize`, `POST /oauth/token`; `null` для чужих путей.
- `authenticateBearer(db, header): Promise<{uid, grantId, grant}>` — бросает `ApiError('unauthenticated')`.
- Операции Worker: `claudeRequestInfo({request}) → {clientName}`, `approveClaudeConnection({request, allow}) → {redirect}`, `listClaudeConnections() → {connections:[{id, clientName, createdAt, lastUsed}]}`, `revokeClaudeConnection({id}) → {ok}`.
- Коллекции: `oauth_clients`, `oauth_requests`, `oauth_codes`, `oauth_grants` (`uid`, `clientId`, `clientName`, `createdAt`, `lastUsed`, `accessHash`, `accessExp`, `refreshHash`, `refreshExp`, `revoked`).
- Токены: `bat_<grantId>_<secret>` и `brt_<grantId>_<secret>`.

- [ ] Тесты: метаданные; регистрация (только https или localhost); authorize с чужим `redirect_uri` → 400 без `Location`; полный путь register → authorize → approve → token → refresh; повтор кода и неверный verifier → `invalid_grant`; `deny` → `error=access_denied`; CIMD-клиент; отзыв и блокировка → `authenticateBearer` отказывает; список подключений только свои.
- [ ] Реализация, `npm test` зелёный, коммит.

### Task 3: MCP и инструменты

**Files:** Create `worker/src/mcp.js`, `worker/src/tools.js`, `worker/test/mcp.test.js`; Modify `worker/src/index.js` (маршрут `/mcp`).

**Produces:**
- `handleMcp(request, env, deps): Promise<Response>` — 401 с `WWW-Authenticate: Bearer resource_metadata="<origin>/.well-known/oauth-protected-resource"`; методы `initialize`, `ping`, `tools/list`, `tools/call`; уведомления → 202.
- `TOOLS: {name, title, description, inputSchema, annotations:{readOnlyHint, destructiveHint}, run(ctx, args)}[]`, имена как в спецификации: `list_boards`, `get_board`, `get_card`, `search_cards`, `my_deadlines`, `create_board`, `create_space`, `rename_space`, `create_column`, `update_column`, `create_card`, `update_card`, `move_card`, `archive_card`, `add_comment`.

- [ ] Тесты: без токена 401 с заголовком; `tools/list` с пометками; права (владелец, редактор, читатель, чужой, пароль); создание карточек всех типов в формате `board.html`; таблица (`cols`, `rows`, `colHeaders`, `rowHeaders`, `tableData`); перенос и архив; вкладки и колонки транзакцией; журнал «через Claude»; лимит 60 в минуту.
- [ ] Реализация, `npm test` зелёный, коммит.

### Task 4: Сайт

**Files:** Create `connect-claude.html`, `claude-connect.js`, `assets/claude-connector.png`; Modify `index.html` (блок в `profileModal`, подключение скрипта), `api.js` (экспорт `endpoint()`).

- [ ] Страница согласия: вход через Google (Firebase), название клиента, «Разрешить»/«Отмена», перенаправление.
- [ ] Блок «Claude» в настройках профиля: адрес `endpoint() + '/mcp'` с «Копировать», инструкция из 4 шагов со скриншотом, пометки о бесплатном тарифе и Team/Enterprise, список подключений с «Отключить».
- [ ] `python3 scripts/check-inline-js.py` и `node --test tests/` зелёные, коммит.

### Task 5: Документация

- [ ] `worker/README.md`: новые адреса и коллекции. Коммит.
