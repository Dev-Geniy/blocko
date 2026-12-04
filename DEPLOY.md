# Blocko Pro — сервер

Сайт — статические файлы (GitHub Pages). Серверу осталось немного: вход на доску по паролю,
сохранение пароля, сгорающие файлы чата и удаление проекта. Это делает Cloudflare Worker (`worker/`),
бесплатного тарифа Cloudflare и Firebase Spark достаточно.

## Сервер Cloudflare

1. Зарегистрируйтесь на https://dash.cloudflare.com/sign-up и откройте **Workers & Pages**.
2. Скопируйте **Account ID**.
3. Создайте токен: https://dash.cloudflare.com/profile/api-tokens → шаблон **Edit Cloudflare Workers**.
4. Firebase Console → ⚙️ Project settings → Service accounts → **Generate new private key**. Файл `.json` никому не отправляйте.
5. GitHub → Settings → Secrets and variables → Actions → добавьте `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`, `FIREBASE_SERVICE_ACCOUNT`.
6. Actions → **«Деплой API (Cloudflare)»** → **Run workflow**. Адрес сервера сам запишется в `api-endpoint.json`.

Дальше сервер обновляется сам после каждого изменения `worker/` в `main`.
Секреты PayPal (`PAYPAL_CLIENT_ID`, `PAYPAL_SECRET`) больше не нужны — их можно удалить из GitHub и Cloudflare.

## Правила базы

Firebase Console → Firestore Database → Rules → вставьте содержимое `firestore.rules` → **Publish**.
Или выдайте сервисному аккаунту роль `Firebase Rules Admin`, и правила будет публиковать workflow «Правила базы (Firebase)».

## Программа для Windows

Actions → **«Программа для Windows»** → **Run workflow**. Соберётся `Blocko-Setup.exe` и появится в разделе Releases;
кнопка «Скачать на ПК» на сайте ведёт на последний релиз. Подробности — `desktop/README.md`.

## Администраторы

Вход в `admin.html`: владелец или email из `system/admins.emails`. Список меняет только владелец.

## Проверки

```bash
python3 scripts/check-inline-js.py
node --test tests/security.test.js
cd worker && npm test
```
