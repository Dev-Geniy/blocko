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

Необязательные секреты (без них этот канал напоминаний просто выключен): `VAPID_PRIVATE_KEY` (пуши),
`BREVO_API_KEY` (письма), `TELEGRAM_BOT_TOKEN` (токен бота @blocko_pro_bot от @BotFather — уведомления в Telegram).
После добавления секрета запустите Actions → «Деплой API (Cloudflare)» → Run workflow, чтобы он попал на сервер.
Вебхук бота сервер регистрирует сам, когда кто-то впервые нажимает «Подключить Telegram».
Секреты PayPal (`PAYPAL_CLIENT_ID`, `PAYPAL_SECRET`) больше не нужны — их можно удалить из GitHub и Cloudflare.

## Правила базы

Firebase Console → Firestore Database → Rules → вставьте содержимое `firestore.rules` → **Publish**.
Или выдайте сервисному аккаунту роль `Firebase Rules Admin`, и правила будет публиковать workflow «Правила базы (Firebase)».

## Программа для Windows и Linux

Actions → **«Программа для ПК»** → **Run workflow**. Соберутся `Blocko-Setup.exe` и `Blocko.AppImage` и появится в разделе Releases;
на сайте нет прямых ссылок на файлы: тихая ссылка «Программа для ПК» в подвале ведёт на страницу релизов, где файл скачивают сами. Подробности — `desktop/README.md`.

## Администраторы и модерация

Вход в `admin.html`: владелец или email из `system/admins.emails`. Список меняет только владелец.

Разделы: «База данных», «Доски», «Саппорт», «Логи системы». В «Досках» администратор открывает любую доску
только для чтения, указав причину. Участники этого не видят, а открытие записывается в логи.
Можно убрать участников, заблокировать людей и удалить доску. Эти действия выполняет сервер (`adminModerate` в `worker/`).

Блокировка навсегда (до снятия администратором):
- `banned/{uid}` и `banned_emails/{email}`: правила базы закрывают такому аккаунту всё чтение и запись;
- вход в аккаунт Firebase отключается: ключу сервера нужна роль, позволяющая менять пользователей Auth
  (у стандартного ключа `firebase-adminsdk` она есть);
- пользователь удаляется из чужих досок;
- браузер запоминает блокировку: вход с него в другой аккаунт тоже закрывается и попадает в логи («Обход блокировки»).

## Проверки

```bash
python3 scripts/check-inline-js.py
node --test tests/security.test.js
cd worker && npm test
```

## Тарифы и хранилище файлов

- Учёт мест и хранилища работает сразу после деплоя сервера и правил базы. Пока в админке
  («Тарифы») ограничения выключены, сайт только предупреждает о превышении лимитов.
- Включайте ограничения вместе с приёмом оплаты: админка → «Тарифы» → «Выключены — включить».
- **Хранилище файлов R2** (картинки и файлы до 25 МБ): Cloudflare → R2 → создать корзину
  `blocko-files` (Cloudflare попросит привязать карту; 10 ГБ в месяц бесплатно), затем убрать `#`
  у блока `[[r2_buckets]]` в `worker/wrangler.toml`. Без R2 картинки по-прежнему уходят на imgbb,
  а файлы чата до 700 КБ — в базу.
