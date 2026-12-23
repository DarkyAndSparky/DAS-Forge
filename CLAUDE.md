# DAS-Forge core: правила для ИИ-агента

Ядро `@das-forge/core` (Node >= 26, ESM, Express 5, Zod v4, `node:sqlite`, Vitest 5, ESLint 10). Пакеты: `packages/core`, `packages/db-postgres`, `packages/db-mariadb`, `packages/documents-pdf`, `packages/spreadsheets` (таблицы, с 0.1.520), `packages/auth-webauthn` (ключи, с 0.1.520), `packages/auth-esign` (вход по ЭЦП, с 0.1.523, черновик); пример `examples/workshop`; шаблон `templates/app`.

Где что: свод правил `docs/internal/development-rules.md` (главный), `docs/internal/engineering-rules.md`, решения `docs/adr/`, задачи `docs/internal/open-work.md` (в том числе клиенты Tauri/Android, раздел 7), упущения `docs/internal/gaps-core.md`. Правила кода ядра: `packages/core/CLAUDE.md`.

## Всегда
- Каждую поставку: поднять версию (`npm run version:set -- X`) и обновить доки (описание текущей версии в `docs/guide`, история в CHANGELOG, `README.md` со списком состава репозитория), владелец проверяет это отдельно.
- После слияния владельца в `main` взять оттуда манифесты, `package-lock.json` и workflow за основу.
- Термины и слова из отчётов: `docs/guide/20-glossary.md`.
- Отвечать по-русски. Владелец не программист, работает на Windows; «go», «го», «давай», «продолжай» значит продолжать с очередного пункта плана.
- Перед правкой читать код, вызывающих и тесты. Перед своим кодом смотреть `docs/internal/dependencies-target.md`; если свой код лучше готовой зависимости, объяснить и спросить.
- Минимальный диф, стиль соседнего кода. Исправление бага = регрессионный тест; баг от чужого инструмента (axe, LibreOffice, вывод пользователя) тоже.
- Тесты на Windows запускает владелец; работа не ждёт их. В песочнице нет реестра npm, но есть LibreOffice и Chromium: проверять на них.
- В отчёте честно: метки VERIFIED / PARTIALLY VERIFIED / NOT VERIFIED / FAILED / BLOCKED; в каждом выпуске раздел «Не проверено». Браузер и PostgreSQL в песочнице не проверить: так и писать.

## Никогда
- Не готовить 0.2.0 и не менять MINOR (остаётся 0.1.x), пока владелец явно не скажет.
- Не запускать параллельных субагентов (бесплатный тариф, лимиты): работать по пунктам последовательно.
- Не писать «тесты прошли», если их не запускали. Не ослаблять тест ради зелёного результата. Не глушить ошибки.
- Не менять схему общей БД, авторизацию, CI, не удалять данные и не публиковать без согласия владельца.
- Не класть клиентский код (Tauri, Android, PWA) в ядро: он живёт в отдельных репозиториях.
- Не добавлять пакет без причины; версию проверять на npmjs.com, не по памяти.

## Выпуск версии
1. Запись `## [X]` сверху `packages/core/CHANGELOG.md` (Added/Changed/Fixed и «Не проверено»).
2. `npm run version:set -- X`, `npm run docs`, `npm run lint`, `npm run lock:check`, `node scripts/check-tracked.mjs`, `node scripts/sync-db-report.mjs --check`, `node scripts/code-hygiene.mjs --check`, `npm run typecheck`.
3. Полный прогон `vitest run` в `packages/core` (в песочнице на копии сборки, около 2 минут) и, если трогали пример, в `examples/workshop`.
4. Архив из корня проекта: `zip -qr <каталог>/das-forge-core-X.zip . -x '*/node_modules/*' 'node_modules/*' '.git/*'`; отдать файлом, отчёт по-русски.
5. Порядок проверки у владельца: `docs/guide/13-new-version.md` (`lock:check`, `npm ci`, затем `npm install --no-save @axe-core/playwright`, lint, typecheck, test, `test:e2e`).
