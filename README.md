<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="packages/core/assets/brand/logo-dark.png">
    <img src="packages/core/assets/brand/logo.png" width="140" alt="DAS-Forge">
  </picture>
</p>

<h1 align="center">DAS-Forge</h1>

<p align="center">
  Общая платформа для внутренних приложений: безопасность, администрирование, переводы и оформление — один раз, в ядре.<br>
  Документация для версии ядра <b><!--core-version-->0.1.597<!--/core-version--></b>
</p>

<p align="center">
  <a href="https://github.com/DarkyAndSparky/DAS-Forge/actions/workflows/ci.yml"><img alt="CI" src="https://img.shields.io/github/actions/workflow/status/DarkyAndSparky/DAS-Forge/ci.yml?branch=main&label=CI&style=flat-square"></a>
  <a href="https://github.com/DarkyAndSparky/DAS-Forge/actions/workflows/security.yml"><img alt="security" src="https://img.shields.io/github/actions/workflow/status/DarkyAndSparky/DAS-Forge/security.yml?branch=main&label=security&style=flat-square"></a>
  <a href="https://scorecard.dev/viewer/?uri=github.com/DarkyAndSparky/DAS-Forge"><img alt="OpenSSF Scorecard" src="https://api.scorecard.dev/projects/github.com/DarkyAndSparky/DAS-Forge/badge"></a>
  <a href="https://www.bestpractices.dev/projects/18086"><img alt="OpenSSF Best Practices" src="https://www.bestpractices.dev/projects/18086/badge"></a>
  <a href="https://www.bestpractices.dev/projects/18086"><img alt="OpenSSF Baseline" src="https://www.bestpractices.dev/projects/18086/baseline"></a>
  <img alt="version" src="https://img.shields.io/github/package-json/v/DarkyAndSparky/DAS-Forge?filename=packages%2Fcore%2Fpackage.json&label=core&style=flat-square&color=0f766e">
  <img alt="license" src="https://img.shields.io/github/license/DarkyAndSparky/DAS-Forge?style=flat-square&color=blue">
  <img alt="last commit" src="https://img.shields.io/github/last-commit/DarkyAndSparky/DAS-Forge?style=flat-square">
  <img alt="code size" src="https://img.shields.io/github/languages/code-size/DarkyAndSparky/DAS-Forge?style=flat-square">
</p>

## На чём построено

Блок собирается из `package.json` и `Cargo.toml` командой `npm run docs`, поэтому версии не расходятся с кодом. Подробный список с лицензиями и назначением — в [руководстве по зависимостям](docs/guide/12-dependencies.md).

<!--stack-->
| Блок | Технологии |
|---|---|
| **Платформа** | <img alt="Node.js ≥26" src="https://img.shields.io/badge/Node.js-%E2%89%A526-5fa06a?style=flat-square&logo=nodedotjs&logoColor=white"> <img alt="Express 5.3" src="https://img.shields.io/badge/Express-5.3-444444?style=flat-square&logo=express&logoColor=white"> <img alt="Zod 4.6" src="https://img.shields.io/badge/Zod-4.6-3068b7?style=flat-square&logo=zod&logoColor=white"> <img alt="node:sqlite встроен" src="https://img.shields.io/badge/node%3Asqlite-%D0%B2%D1%81%D1%82%D1%80%D0%BE%D0%B5%D0%BD-0f80cc?style=flat-square&logo=sqlite&logoColor=white"> <img alt="PostgreSQL (pg) 8.23" src="https://img.shields.io/badge/PostgreSQL%20(pg)-8.23-336791?style=flat-square&logo=postgresql&logoColor=white"> <img alt="MariaDB 3.4" src="https://img.shields.io/badge/MariaDB-3.4-003545?style=flat-square&logo=mariadb&logoColor=white"> <img alt="pino 10.4" src="https://img.shields.io/badge/pino-10.4-687634?style=flat-square"> <img alt="nodemailer 10.6" src="https://img.shields.io/badge/nodemailer-10.6-22b573?style=flat-square"> |
| **Безопасность** | <img alt="argon2 0.45" src="https://img.shields.io/badge/argon2-0.45-7f1d1d?style=flat-square"> <img alt="helmet 9" src="https://img.shields.io/badge/helmet-9-1f2937?style=flat-square"> <img alt="express-rate-limit 8.7" src="https://img.shields.io/badge/express--rate--limit-8.7-374151?style=flat-square"> <img alt="otplib 13.6" src="https://img.shields.io/badge/otplib-13.6-0f766e?style=flat-square"> <img alt="DOMPurify 3.5" src="https://img.shields.io/badge/DOMPurify-3.5-0f766e?style=flat-square"> <img alt="ssh2 1.17" src="https://img.shields.io/badge/ssh2-1.17-4b5563?style=flat-square"> <img alt="express-session 1.19" src="https://img.shields.io/badge/express--session-1.19-374151?style=flat-square"> <img alt="cors 2.8" src="https://img.shields.io/badge/cors-2.8-374151?style=flat-square"> <img alt="ldapts 9.3" src="https://img.shields.io/badge/ldapts-9.3-4b5563?style=flat-square"> |
| **Файлы и документы** | <img alt="sharp 0.35" src="https://img.shields.io/badge/sharp-0.35-99cc00?style=flat-square"> <img alt="docx 9.17" src="https://img.shields.io/badge/docx-9.17-2b579a?style=flat-square&logo=microsoftword&logoColor=white"> <img alt="yauzl 3.4" src="https://img.shields.io/badge/yauzl-3.4-6b7280?style=flat-square"> <img alt="yazl 3.3" src="https://img.shields.io/badge/yazl-3.3-6b7280?style=flat-square"> <img alt="qrcode 1.5" src="https://img.shields.io/badge/qrcode-1.5-111827?style=flat-square"> <img alt="unpdf 2.2" src="https://img.shields.io/badge/unpdf-2.2-b91c1c?style=flat-square"> <img alt="libheif-js 1.23" src="https://img.shields.io/badge/libheif--js-1.23-4b5563?style=flat-square"> <img alt="multer 2.5" src="https://img.shields.io/badge/multer-2.5-374151?style=flat-square"> |
| **Мониторинг и язык** | <img alt="Prometheus client 0.16" src="https://img.shields.io/badge/Prometheus%20client-0.16-e6522c?style=flat-square&logo=prometheus&logoColor=white"> <img alt="i18next 27.2" src="https://img.shields.io/badge/i18next-27.2-26a69a?style=flat-square&logo=i18next&logoColor=white"> |
| **Клиент (Tauri)** | <img alt="Tauri 2.13" src="https://img.shields.io/badge/Tauri-2.13-ffc131?style=flat-square&logo=tauri&logoColor=white"> <img alt="Rust edition 2021" src="https://img.shields.io/badge/Rust-edition%202021-b7410e?style=flat-square&logo=rust&logoColor=white"> <img alt="keyring 3.6" src="https://img.shields.io/badge/keyring-3.6-8a3b0c?style=flat-square&logo=rust&logoColor=white"> <img alt="tauri-plugin-http 2.10" src="https://img.shields.io/badge/tauri--plugin--http-2.10-c28f0d?style=flat-square&logo=tauri&logoColor=white"> <img alt="Tauri CLI 2.13" src="https://img.shields.io/badge/Tauri%20CLI-2.13-ffc131?style=flat-square&logo=tauri&logoColor=white"> |
| **Качество** | <img alt="Vitest 5.1" src="https://img.shields.io/badge/Vitest-5.1-6e9f18?style=flat-square&logo=vitest&logoColor=white"> <img alt="ESLint 10.17" src="https://img.shields.io/badge/ESLint-10.17-4b32c3?style=flat-square&logo=eslint&logoColor=white"> <img alt="Playwright 1.66" src="https://img.shields.io/badge/Playwright-1.66-2ead33?style=flat-square&logo=playwright&logoColor=white"> <img alt="TypeScript 7" src="https://img.shields.io/badge/TypeScript-7-3178c6?style=flat-square&logo=typescript&logoColor=white"> <img alt="CodeQL GitHub" src="https://img.shields.io/badge/CodeQL-GitHub-24292f?style=flat-square&logo=github&logoColor=white"> <img alt="Trivy образ Docker" src="https://img.shields.io/badge/Trivy-%D0%BE%D0%B1%D1%80%D0%B0%D0%B7%20Docker-1904da?style=flat-square&logo=aqua&logoColor=white"> <img alt="gitleaks секреты" src="https://img.shields.io/badge/gitleaks-%D1%81%D0%B5%D0%BA%D1%80%D0%B5%D1%82%D1%8B-8b0000?style=flat-square"> <img alt="Dependabot зависимости" src="https://img.shields.io/badge/Dependabot-%D0%B7%D0%B0%D0%B2%D0%B8%D1%81%D0%B8%D0%BC%D0%BE%D1%81%D1%82%D0%B8-025e8c?style=flat-square&logo=dependabot&logoColor=white"> |
| **Поставка** | <img alt="Docker node:26" src="https://img.shields.io/badge/Docker-node%3A26-2496ed?style=flat-square&logo=docker&logoColor=white"> <img alt="GitHub Actions CI и выпуск" src="https://img.shields.io/badge/GitHub%20Actions-CI%20%D0%B8%20%D0%B2%D1%8B%D0%BF%D1%83%D1%81%D0%BA-2088ff?style=flat-square&logo=githubactions&logoColor=white"> <img alt="systemd служба Linux" src="https://img.shields.io/badge/systemd-%D1%81%D0%BB%D1%83%D0%B6%D0%B1%D0%B0%20Linux-333333?style=flat-square&logo=linux&logoColor=white"> <img alt="PowerShell Windows" src="https://img.shields.io/badge/PowerShell-Windows-5391fe?style=flat-square&logo=powershell&logoColor=white"> <img alt="nginx · HAProxy балансировщик" src="https://img.shields.io/badge/nginx%20%C2%B7%20HAProxy-%D0%B1%D0%B0%D0%BB%D0%B0%D0%BD%D1%81%D0%B8%D1%80%D0%BE%D0%B2%D1%89%D0%B8%D0%BA-009639?style=flat-square&logo=nginx&logoColor=white"> |
<!--/stack-->

## Что это

Ядро (`@das-forge/core`) для внутренних веб-приложений на Node.js и Express: всё, что обычно пишут заново в каждом проекте, уже работает «из коробки». Приложение подключает ядро и настраивает его опциями, а не переписывает.

**Что внутри**

- **Вход и защита:** пароли (argon2id), второй фактор (TOTP, коды восстановления), сессии, блокировка перебора, баны по адресу и сети, ограничение админки по сетям, журнал аудита с цепочкой хешей.
- **Администрирование:** готовая панель — пользователи, журнал, копии, почта, задачи, обслуживание, оформление, проверка состояния (`doctor`).
- **Данные:** SQLite, PostgreSQL и MariaDB, миграции (с защитой от запуска старого кода на более новой базе), резервные копии (шифрованные, на удалённые хранилища, со ступенчатым хранением вроде `1W:1D,4W:1W,12M:1M`, командами до и после копирования и плановой проверкой, в том числе удалённых копий), загрузка и проверка файлов, чтение и запись электронных таблиц.
- **Интерфейс:** русский и английский, светлая, тёмная и высококонтрастная темы, доступность по WCAG 2.2.
- **Эксплуатация:** планировщик, очередь почты, события в реальном времени, метрики, командная строка, Docker, пакет диагностики для обращения в поддержку (`support-bundle`, кнопка в админке).

**Состав репозитория**

| Папка | Что там |
|---|---|
| `packages/core` | ядро `@das-forge/core` |
| `packages/db-postgres`, `packages/db-mariadb` | драйверы PostgreSQL и MariaDB |
| `packages/documents-pdf` | чтение PDF для модуля документов |
| `packages/spreadsheets` | чтение и запись электронных таблиц (`.xlsx` и другие форматы) |
| `packages/auth-webauthn` | физический ключ или passkey как второй фактор (черновик) |
| `packages/auth-esign` | вход по сертификату электронной подписи через внешний проверяющий сервис (черновик) |
| `examples/workshop` | эталонное приложение, на нём проверяется всё ядро |
| `templates/app` | шаблон нового приложения на ядре |
| `templates/client` | шаблон настольного клиента (Tauri, Rust) |
| `templates/README.md`, `docs/templates` | шаблоны документов организации (политики, реагирование на инциденты) |
| `apps` | будущие рабочие приложения (пока пусто) |
| `docs` | руководство (`guide`, в том числе словарь терминов `20-glossary.md`), внутренние документы и аудиты (`internal`), решения (`adr`), мониторинг (`monitoring`), готовые страницы (`pages`, `index.html`), архив (`archive`) |
| `scripts` | служебные скрипты: версия, сборка документации, проверки, запуск тестов в Docker |
| `fuzz` | фаззинг разбора CSV |
| `.github` | проверки CI, безопасность, выпуск, Dependabot |

## Быстрый старт

```bash
npm install
cd examples/workshop
npm run cli -- user create-admin
npm start            # https://127.0.0.1:9002 (HTTP на 9001 перенаправляет)
```

Требуется Node.js ≥ 26. Тесты: `npm test` из корня.

## Документация

Источник — `docs/guide/`, страница с навигацией — `docs/index.html` (`npm run docs`).

| Раздел | О чём |
|---|---|
| [Быстрый старт](docs/guide/01-quick-start.md) | запуск, минимальное приложение |
| [Модули ядра](docs/guide/02-modules.md) | что даёт каждый модуль, API, примеры |
| [Конфигурация](docs/guide/03-configuration.md) | все ключи, переменные окружения |
| [Безопасность](docs/guide/04-security.md) | модель угроз, защиты, ограничения |
| [Администрирование](docs/guide/05-administration.md) | разделы админки, требования, функции по умолчанию |
| [Переводы](docs/guide/06-translations.md) | i18next, словари, добавление языка |
| [Темы и оформление](docs/guide/07-themes-and-branding.md) | тема, логотип, акценты |
| [Командная строка](docs/guide/08-cli.md) | все команды |
| [Workshop](docs/guide/09-workshop.md) | эталонное приложение |
| [Эксплуатация](docs/guide/10-operations.md) | Docker, копии, журналы, обновление |
| [Разработка ядра](docs/guide/11-development.md) | версия, документация, тесты |

Прочее: [CHANGELOG](packages/core/CHANGELOG.md) · [находки аудита](docs/archive/audit-findings.md) · [внешний аудит ядра](docs/internal/audit-core-external.md) · [пробелы документации](docs/archive/doc-audit.md) · [сверка с планом](docs/internal/roadmap-gaps.md) · [целевые зависимости](docs/internal/dependencies-target.md) · [roadmap](docs/archive/roadmap.md) (исторический).

## Участие и поддержка

[Как участвовать](CONTRIBUTING.md) · [кодекс поведения](CODE_OF_CONDUCT.md) · [управление проектом](GOVERNANCE.md) · [поддержка](SUPPORT.md) · [сообщить об уязвимости](SECURITY.md).

## Версия

Единственный источник — `packages/core/package.json`; в коде — `CORE_VERSION`. Смена: `npm run version:set -- X.Y.Z`, проверка: `npm run version:check`.

## Лицензия

[MIT](LICENSE).
