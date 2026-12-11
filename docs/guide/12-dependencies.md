# Зависимости

Что ядро тянет за собой, зачем, и как за этим следить. Таблицы ниже **собираются из `package.json`** командой `npm run docs` (`scripts/deps-table.mjs`), поэтому не расходятся с кодом; текст вокруг них — ручной. Решения «брать пакет или писать своё» и история подключений — в [целевых зависимостях](../internal/dependencies-target.md).

## Где это видно в работающем приложении

Раздел админки «О системе» (`/admin/about`) показывает две таблицы: зависимости приложения и зависимости ядра (`@das-forge/core`), для каждой — требуемая и установленная версия, лицензия, а у пакетов ядра ещё и назначение. Кнопка «Проверить обновления» спрашивает у npm последние версии и отмечает отстающие. Обновления зависимостей приложения даются готовой командой `npm install …`; для пакетов ядра предлагается `npm update <пакеты>`: она ставит новые версии в пределах диапазона, который разрешает ядро; версию за пределами диапазона принесёт только новый выпуск `@das-forge/core` (`npm update @das-forge/core`). Если копируете таблицу в Excel, столбцы с версиями вставляйте как «Текст»: иначе Excel превращает `1.4.7` в дату. Подробнее — [Администрирование](05-administration.md).

## Правила

1. Новый пакет в ядро — только с записью о назначении в `packages/core/src/admin/dependencies.js`; тест `dependencies.test.js` не пропустит пакет без описания, а `npm run docs` покажет «НЕ ОПИСАН».
2. Тяжёлые и редко нужные пакеты грузятся лениво (колонка «по требованию»); тест `lazy-imports.test.js` следит, чтобы ядро запускалось без них.
3. Версии в `package.json` — не ниже тех, что стоят в проверенном `package-lock.json`; `npm run lock:check` сверяет их.
4. Уязвимости: категория «Dependencies» диагностики doctor сверяет `package-lock.json` с базой советов (advisory) реестра npm, откуда берёт данные и `npm audit` (см. «Проверка уязвимостей» в [Эксплуатации](10-operations.md)); `overrides` в корневом `package.json` закрывают транзитивные пакеты (таблица ниже). Приложению, которое ставит ядро отдельно, нужны такие же `overrides` или свежий `npm audit fix`.

## Зависимости ядра

<!--deps-table:core-->
| Пакет | Версия | Тип | Загрузка | Назначение |
|---|---|---|---|---|
| `zod` | `^4.6.7` | dependency | всегда | Схемы и проверка ввода: конфигурация, тела запросов |
| `argon2` | `^0.45.2` | dependency | по требованию | Хеширование паролей (argon2id) |
| `sharp` | `^0.35.6` | dependency | по требованию | Обработка загружаемых изображений: перекодирование, удаление EXIF |
| `dompurify` | `^3.5.1` | dependency | по требованию | Очистка загружаемых SVG |
| `jsdom` | `^31.0.1` | dependency | по требованию | DOM для DOMPurify при очистке SVG |
| `selfsigned` | `^5.5.0` | dependency | по требованию | Самоподписанный сертификат (режим self-signed, `cert generate`) |
| `semver` | `^7.8.6` | dependency | всегда | Сравнение версий с диапазонами: проверка уязвимостей зависимостей и версии Node |
| `ssh2` | `^1.17.0` | dependency | по требованию | SFTP-приёмник резервных копий |
| `ldapts` | `^9.3.6` | dependency | по требованию | Вход через LDAP / Active Directory |
| `qrcode` | `^1.5.4` | dependency | по требованию | QR-коды для подключения TOTP |
| `helmet` | `^8.3.0` | dependency | всегда | Заголовки безопасности: CSP, COOP/CORP, X-Frame-Options |
| `express-rate-limit` | `^8.7.5` | dependency | всегда | Ограничение частоты запросов (429, Retry-After) |
| `cors` | `^2.8.6` | dependency | всегда | CORS по точному списку источников |
| `compression` | `^1.8.2` | dependency | всегда | Сжатие ответов (SSE не сжимается) |
| `nodemailer` | `^10.6.4` | dependency | по требованию | Отправка системных писем (SMTP, DKIM) |
| `@prometheus-io/client` | `0.16.1` | dependency | по требованию | Метрики Prometheus (`/metrics`), только при включённых метриках |
| `otplib` | `^13.6.0` | dependency | всегда | Одноразовые коды TOTP |
| `pino` | `^10.4.0` | dependency | всегда | Структурированные журналы |
| `pino-http` | `^11.0.0` | dependency | всегда | Журнал запросов (access log) |
| `yauzl` | `^3.4.0` | dependency | всегда | Чтение ZIP: проверка загрузок, восстановление копий, чтение Excel |
| `yazl` | `^3.3.1` | dependency | всегда | Запись ZIP: резервные копии, выгрузка в Excel |
| `multer` | `^2.5.0` | dependency | по требованию | Приём multipart-загрузок (один файл в память, жёсткий лимит) |
| `uuid` | `^14.0.3` | dependency | всегда | Идентификаторы запросов и имена загружаемых файлов |
| `libheif-js` | `^1.23.7` | dependency | по требованию | Декодер HEIC/HEIF (WASM) для загрузок с телефона |
| `docx` | `^9.16.2` | dependency | по требованию | Отчёты в формате .docx |
| `i18next` | `^27.2.10` | dependency | по требованию | Переводы ru/en: пространства имён, множественные формы |
| `express` | `^5.3.0` | peer, необязательная | всегда | HTTP-сервер (peer: ставит приложение) |
| `cookie-parser` | `^1.4.7` | peer, необязательная | всегда | Разбор cookie для сессий и CSRF (peer) |
| `express-session` | `^1.19.0` | peer, необязательная | по требованию | Сессии: подписанная cookie и своё хранилище в SQLite (peer) |
| `pino-pretty` | `^13.2.0` | peer, необязательная | по требованию | Читаемый вывод журналов в терминале (peer, необязателен) |
<!--/deps-table:core-->

Тип `peer` значит, что пакет ставит приложение (у ядра он объявлен как обязательное условие совместимости); «необязательная» — без него ядро работает, теряя только соответствующую возможность.

## Что ставится отдельно: программы и пакеты

Всё, что не приходит вместе с ядром (`npm ci`), собрано здесь: откуда взять, как поставить, как проверить и что будет, если этого нет. Те же ссылки показаны в сообщениях об ошибках, в разделе админки «Хранилища» и в `doctor`.

| Что | Для чего | Откуда | Как поставить | Как проверить | Если нет |
|---|---|---|---|---|---|
| Node.js 26 и выше | запуск ядра | <https://nodejs.org/> | установщик с сайта или менеджер версий | `node -v` | ядро не запустится; `doctor` сверяет версию с выпусками |
| `rclone` (программа) | места хранения типа `rclone` (Google Drive, OneDrive, Dropbox и др.) | <https://rclone.org/install/>, исходный код <https://github.com/rclone/rclone> | `apt install rclone`, `winget install Rclone.Rclone`; затем `rclone config` | `rclone version`; `doctor` («Программа rclone») | копия в это место не уходит, в журнале ошибка со ссылкой |
| `ffprobe` (из пакета ffmpeg) | сведения о звуке и видео (модуль `media`) | <https://ffmpeg.org/download.html>, <https://github.com/FFmpeg/FFmpeg> | `apt install ffmpeg`, `winget install Gyan.FFmpeg`; путь в `media.ffprobePath` | `ffprobe -version`; `doctor` («Программа ffprobe») | модуль работает, файлы принимаются без проверки |
| PostgreSQL (сервер) | база вместо встроенной | <https://www.postgresql.org/download/> | см. раздел «PostgreSQL вместо встроенной базы» в главе «Эксплуатация» | `psql --version`; `doctor` («Драйвер PostgreSQL», «PostgreSQL TLS») | остаётся встроенная база |
| `@das-forge/db-postgres`, `pg` | драйвер PostgreSQL | <https://www.npmjs.com/package/pg> | `npm install @das-forge/db-postgres pg` | `doctor` | запуск с `driver: postgres` завершится ошибкой со ссылкой |
| `@das-forge/db-mariadb`, `mariadb` | драйвер MariaDB | <https://www.npmjs.com/package/mariadb> | `npm install @das-forge/db-mariadb mariadb` | `doctor` (проверка пока не добавлена) | запуск с `driver: mariadb` завершится ошибкой со ссылкой |
| `@das-forge/spreadsheets` | таблицы .xlsx/.xlsm/.xlsb/.ods/.xls (свой код) | <https://github.com/DarkyAndSparky/DAS-Forge> | `npm install @das-forge/spreadsheets` | `npm ls @das-forge/spreadsheets` | таблицы не читаются и не пишутся |
| `@das-forge/auth-webauthn` | физический ключ / passkey (WebAuthn), черновик без независимого разбора | <https://github.com/DarkyAndSparky/DAS-Forge> | `npm install @das-forge/auth-webauthn` | `npm ls @das-forge/auth-webauthn` | вход по ключу недоступен |
| `@das-forge/auth-esign` | вход по сертификату ЭЦП (SIGEX и любой HTTP-проверяющий), черновик без независимого разбора | <https://github.com/DarkyAndSparky/DAS-Forge> | `npm install @das-forge/auth-esign`; проверяющий и программа подписи см. README пакета по странам | `npm ls @das-forge/auth-esign` | вход по ЭЦП недоступен |
| `@das-forge/documents-pdf`, `unpdf` | чтение PDF | <https://www.npmjs.com/package/unpdf> | `npm install @das-forge/documents-pdf unpdf` | `npm ls unpdf` | PDF не читаются |
| `pino-pretty` | цветной вывод журнала при разработке | <https://www.npmjs.com/package/pino-pretty> | `npm install -D pino-pretty` | запуск в режиме разработки | журнал пишется строками JSON, одно предупреждение |
| `express`, `cookie-parser`, `express-session` | веб-часть (peer-зависимости приложения) | <https://www.npmjs.com/package/express> | `npm install express cookie-parser express-session` | запуск сервера | сервер не стартует, в ошибке имя пакета |

Пакеты `ssh2`, `ldapts`, `sharp`, `argon2`, `selfsigned`, `yauzl`, `yazl`, `multer`, `i18next`, `@prometheus-io/client` и другие из таблицы «Зависимости ядра» ставятся вместе с ядром: отдельно их ставить не надо. Если такой пакет «не найден», обычно достаточно повторить `npm ci`.

Правило проекта: упоминая внешний инструмент, документация и сообщения называют, откуда его взять и как применить; новая внешняя программа добавляется сюда в тот же релиз (проверяет тест `external-tools`).

## Зависимости шаблона приложения

То, что нужно приложению сверх ядра (шаблон `templates/app`; у каждого приложения свой список).

<!--deps-table:app-->
| Пакет | Версия |
|---|---|
| `@das-forge/core` | `^0.2.0` |
| `cookie-parser` | `^1.4.7` |
| `express` | `^5.3.0` |
| `express-session` | `^1.19.0` |
| `i18next` | `^27.2.10` |
| `zod` | `^4.6.7` |
<!--/deps-table:app-->

## Только для разработки

Не попадают в рабочую установку.

<!--deps-table:dev-->
| Пакет | Версия | Где |
|---|---|---|
| `@types/node` | `^26.6.11` | корень |
| `eslint` | `^10.16.0` | корень |
| `fast-check` | `^4.11.0` | корень |
| `typescript` | `^7.0.2` | корень |
| `vitest` | `^5.1.2` | packages/core |
| `pino-pretty` | `^13.2.0` | packages/core |
| `jsqr` | `^1.4.0` | packages/core |
| `supertest` | `^7.3.2` | examples/workshop |
| `@playwright/test` | `^1.65.2` | examples/workshop |
<!--/deps-table:dev-->

## Лицензии

Лицензии производственных зависимостей проверяет команда `app deps licenses` (она же шаг сборки на GitHub): вердикт `ok` для разрешённых лицензий, `REVIEW` для остальных, `UNKNOWN` когда лицензия не указана. Из 284 производственных пакетов (на 0.1.271) почти все разрешены по умолчанию (MIT, ISC, BSD, Apache-2.0 и подобные). Два семейства пакетов проверены вручную и разрешены явно (`--allow LGPL-3.0,LGPL-3.0-or-later`):

| Пакет | Лицензия | Как используется |
|---|---|---|
| `@img/sharp-libvips-*`, `@img/sharp-*` (через `sharp`) | LGPL-3.0-or-later | готовые двоичные библиотеки libvips, подгружаются как есть, без изменений |
| `libheif-js` | LGPL-3.0 | WASM-декодер HEIC, подключается как библиотека без изменений |

Юридическую оценку для вашего способа распространения нужно подтвердить отдельно: LGPL допускает использование библиотеки в программе под другой лицензией при условии неизменённой библиотеки и сохранения лицензионных уведомлений. Новый пакет с LGPL, GPL, AGPL или MPL в эту таблицу сам не попадёт: его нужно разобрать и дописать сюда.

## `overrides` корневого `package.json`

Закрывают уязвимости в транзитивных пакетах, которые нельзя поднять напрямую.

<!--deps-table:overrides-->
| Пакет | Версия |
|---|---|
| `proxy-addr` | `^2.0.8` |
| `body-parser` | `^2.4.0` |
<!--/deps-table:overrides-->

**См. также:** [Безопасность](04-security.md), [Консольные команды](08-cli.md) (`deps`), [Эксплуатация](10-operations.md).
