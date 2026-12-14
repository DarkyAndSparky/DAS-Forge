# Клиент на Tauri (десктоп и Android)

Как собрать первое приложение-клиент к серверу на ядре. Клиент живёт **в отдельном репозитории** (план — `docs/internal/open-work.md` §7), ядро даёт серверную часть: токены устройств, вход подтверждением с другого устройства, вход по QR, описание API (`/openapi.json`) и минимальную версию клиента.

## 0. Готовый шаблон

В `templates/client/` лежит рабочий каркас: окно входа (подтверждением на другом устройстве или кодом от администратора), принятие лицензии, учётная запись со сменой пароля, свои устройства, «о системе», документы. Скопируйте папку в свой репозиторий и следуйте `templates/client/README.md`; разделы ниже объясняют, что в нём и зачем. Весь разговор с сервером — `ui/api.js`; он проверен тестом `examples/workshop/test/client-template.test.js` на настоящем workshop.

## 0.1. Собрать и проверить одним скриптом (Windows)

`scripts\tauri-check.ps1` делает всё подряд: смотрит, что установлено (Node, Rust, сборочные инструменты Visual Studio, WebView2), копирует `templates\client` в `~\forge-check\client`, проверяет файлы интерфейса и JSON, делает значок-заглушку, запускает `cargo check` (и замечания `cargo fmt`/`clippy`), собирает приложение, запускает его на 10 секунд, проверяет, что окно и WebView2 живы, снимает скриншот и складывает логи в `tauri-logs-<версия>-<дата>.zip`. Готовый exe копируется в `~\forge-check\client-out`.

```
powershell -ExecutionPolicy Bypass -File .\scripts\tauri-check.ps1
.\scripts\tauri-check.ps1 -Install                       # предложит поставить недостающее через winget
.\scripts\tauri-check.ps1 -Server http://localhost:3000  # разрешить клиенту обращаться к вашему серверу (в рабочей копии)
.\scripts\tauri-check.ps1 -Bundle                        # ещё и установщики
.\scripts\tauri-check.ps1 -DebugBuild -NoRun             # быстрая отладочная сборка без запуска
.\scripts\tauri-check.ps1 -Android                       # APK (нужны Android Studio, NDK, Java)
```

Папка `src-tauri\target` (кэш сборки Rust, около 2 ГБ) нужна только для следующих быстрых сборок; готовое приложение (exe около 14 МБ) лежит в `client-out`. Хотите освободить место: `-CleanAfter` или просто удалите `target`.

Первый запуск долгий (Rust скачивает и собирает пакеты, 5-15 минут); повторные быстрее, потому что папка `target` сохраняется (`-Clean` стирает её). Пришлите архив с логами: в нём `summary.txt`, лог каждого шага и `window.png`.

## 1. Что поставить (один раз)

Источник: [Tauri 2, Prerequisites](https://v2.tauri.app/start/prerequisites/).

Windows:
1. Microsoft C++ Build Tools, при установке отметить «Desktop development with C++».
2. WebView2 — в Windows 10/11 уже есть.
3. Rust через `rustup`, тулчейн MSVC. Проверка: `rustup default stable-msvc`.
4. Node.js LTS (`node -v`, `npm -v`).

Для Android дополнительно:
1. Android Studio. В SDK Manager отметить: Android SDK Platform, Platform-Tools, NDK (Side by side), Build-Tools, Command-line Tools.
2. Переменные окружения `JAVA_HOME` (папка `jbr` внутри Android Studio), `ANDROID_HOME` (обычно `%LocalAppData%\Android\Sdk`) и `NDK_HOME` (папка версии внутри `ndk`). Команда для `NDK_HOME` есть на странице Tauri выше.
3. `rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android`

## 2. Создать проект

```
npm create tauri-app@latest das-client
cd das-client
npm install
npm run tauri dev
```

Мастер спросит язык интерфейса (выбирайте TypeScript/JavaScript и простой шаблон, например Vanilla). Для телефона: `npm run tauri android init`, затем `npm run tauri android dev`.

## 3. Как клиент ходит к серверу

Запросы делайте через `@tauri-apps/plugin-http` (идут из Rust, без ограничений CORS браузера), а не через обычный `fetch`:

```
npm run tauri add http
```

В `src-tauri/capabilities/default.json` разрешите только адрес вашего сервера:

```json
{ "identifier": "http:default", "allow": [{ "url": "https://forge.example.com/*" }] }
```

Для проверки на сервере с самоподписанным сертификатом у `fetch` плагина есть параметр `danger: { acceptInvalidCerts: true }` (с версии плагина 2.3.0). Оставлять его в боевой сборке нельзя.

## 4. Вход (порядок запросов к серверу)

Все пути ниже — от `basePath` сервера (в примере workshop это `/device`). Каждый запрос клиента несёт заголовки `X-Client-Name` и `X-Client-Version`: сервер отказывает слишком старым версиям (`clientVersionGate`).

1. **Подтверждение с другого устройства.** `POST /device/start` → сервер отдаёт код вида `ABCD-2345` и секрет опроса. Человек вводит код на уже вошедшем устройстве (страница подтверждения, `GET /device/request`, `POST /device/approve`). Клиент опрашивает `POST /device/poll`, пока не получит токен `dft_…`.
2. **QR от администратора.** Администратор создаёт одноразовый код, клиент читает ссылку `dasforge://pair?s=<сервер>&c=<код>` и отправляет её содержимое в `POST /device/redeem`.
3. Дальше каждый запрос идёт с заголовком `Authorization: Bearer dft_…`. `GET /device/me` — кто я; `POST /device/logout` — выйти и отозвать токен.

Токен храните не в файле открытым текстом, а в защищённом хранилище ОС (для Tauri — плагин Stronghold или keyring-плагины сообщества; выбор ещё не сделан, см. open-work §7).

## 5. Что не проверено

Шаблон клиента собран и запущен на Windows (0.1.444): окно открывается, вход по коду администратора работает. Токен входа хранится в системном хранилище (Windows Credential Manager, macOS Keychain, Secret Service на Linux) через две небольшие команды Rust (`secret_get`, `secret_set`, `secret_delete` в `src-tauri/src/lib.rs`, доступно только имя `session`), а не в `localStorage`; на телефоне и в обычном браузере системного хранилища нет, поэтому токен по умолчанию живёт только в памяти (после перезапуска нужно войти снова). Если человек согласен, на вкладке «О системе» кнопка «Запомнить вход в файлах приложения» включает хранение в `localStorage` (менее защищённо; согласие запоминается). Вкладка показывает текущий режим: `secure`, `insecure-fallback` или `not-persistent`. Выход ждёт, пока токен реально удалён из хранилища; ошибка записи или удаления показывается сверху окна и не скрывается. Запись доводится до конца при закрытии окна. Android: плагина Keystore в шаблоне нет, поэтому там действует режим «только в памяти», пока плагин не добавлен. Старый токен из `localStorage` переносится в хранилище при первом запуске новой сборки. Не проверялось: работа хранилища на macOS и Linux, сборка под Android, preflight-запросы (CORS) от WebView.
