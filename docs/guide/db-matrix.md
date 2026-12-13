# Матрица совместимости с СУБД

Что работает на SQLite (встроенная база), PostgreSQL и MariaDB. Статус пишется только там, где его подтверждает тест, который идёт на настоящем сервере (`npm run docker:test -- --postgres` / `--mariadb`, а в CI — задачи `postgres` и `mariadb`). Таблицу читает тест-страж `packages/core/test/db-matrix.test.js`: он проверяет, что у каждого `supported` есть существующий тест-доказательство, а у каждого `limited`, `experimental`, `no` указана причина.

Статусы: **supported** — подтверждено тестом на настоящем сервере; **limited** — работает частично (причина указана); **experimental** — код через общий слой есть, но на этой СУБД не проверялся; **no** — не работает.

SQLite — основная СУБД, все подсистемы `supported` (весь набор тестов идёт на ней). Ниже — только PostgreSQL и MariaDB.

| Подсистема (`packages/core/src/…`) | PostgreSQL | MariaDB | Подтверждение PG (`packages/db-postgres/test/…`) | Подтверждение MariaDB (`packages/db-mariadb/test/…`) | Причина / план |
| --- | --- | --- | --- | --- | --- |
| `database` | supported | supported | driver.test.js, contract.test.js, fts.test.js, copy.test.js | contract.test.js, live.test.js | Контракт драйвера (11 проверок) идёт на обоих серверах. Полнотекстовый поиск проверен только на PostgreSQL. |
| `auth` | supported | experimental | core.test.js, admin.test.js | — | На MariaDB эти подсистемы ещё не гонялись (план D4: расширить контракт и прогнать модули). |
| `accounts` | supported | experimental | core.test.js, standard-jobs.test.js | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `admin` | supported | experimental | admin.test.js, admin-forms.test.js | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `alerts` | supported | experimental | admin.test.js | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `audit` | supported | limited | core.test.js, admin.test.js | live.test.js | На MariaDB проверена цепочка и запись; поиск, архив и вычистка не проверялись. |
| `security` | supported | experimental | more.test.js, admin.test.js | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `notifications` | supported | experimental | core.test.js | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `privacy` | supported | experimental | core.test.js, admin.test.js | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `email` | supported | experimental | core.test.js, standard-jobs.test.js | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `policy` | supported | experimental | clients.test.js | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `scheduler` | limited | experimental | standard-jobs.test.js, cluster.test.js | — | Задачи и выбор лидера работают на PostgreSQL. Автоматическое восстановление из копии — только SQLite (план A4); резервная копия PG/MariaDB делается дампом и проверяется, но восстанавливается вручную `pg_restore` / `mariadb`. |
| `health` | supported | experimental | more.test.js | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `cli` | limited | experimental | core.test.js | — | Часть консольных команд ещё обращается к базе синхронно (счётчик `sync-db-report`, план D3); на PostgreSQL проверены основные. |
| `entities` | supported | experimental | entities-migrate.test.js, tenancy-store.test.js | — | Таблицы по описанию на MariaDB не проверялись. |
| `tenancy` | supported | experimental | tenancy-store.test.js | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `http` | supported | experimental | rate-store.test.js, clients.test.js | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `branding` | experimental | experimental | — | — | Есть асинхронный путь, на настоящих PostgreSQL и MariaDB не гонялся (план D4). |
| `announcement` | experimental | experimental | — | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `maintenance` | experimental | experimental | — | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `sync` | experimental | experimental | — | — | Лента изменений офлайн-клиента: на PG/MariaDB не гонялась. |
| `outbox` | experimental | experimental | — | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
| `device-tokens` | experimental | experimental | — | — | На MariaDB этот модуль не гонялся, как и `auth` (план D4). |
