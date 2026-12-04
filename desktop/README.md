# Blocko для Windows и Linux

Программа открывает blocko.cloud в своём окне, поэтому всегда свежая и работает с теми же проектами.
После первого запуска открывается и без интернета (кэш сайта).
Вход через Google происходит в обычном браузере и возвращается в программу.

**Сборка:** GitHub → Actions → «Программа для ПК» → Run workflow. Появится релиз с `Blocko-Setup.exe` (Windows) и `Blocko.AppImage` (Linux: `chmod +x Blocko.AppImage`, затем запустить).
Файл не подписан сертификатом, поэтому Windows SmartScreen покажет «Подробнее → Выполнить в любом случае».

Локально: `npm install && npm start`, тесты: `node --test login.test.js`.
