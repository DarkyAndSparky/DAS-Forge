/**
 * Doctor output in Russian. The checks keep producing English text with
 * stable names (scripts and tests rely on them); this module translates a
 * finished report for people. English is the source language, so `en`
 * returns the report unchanged. A line with no rule stays in English rather
 * than being guessed, and the test suite fails when a check in the core has
 * no rule.
 */

const CATEGORIES = {
  Runtime: 'Среда выполнения', Database: 'База данных', Storage: 'Хранилища', Security: 'Безопасность',
  Hardening: 'Защита', Application: 'Приложение', Dependencies: 'Зависимости', Certificate: 'Сертификат', Integrations: 'Интеграции',
};

const NAMES = {
  'Node.js version': 'Версия Node.js', Platform: 'Платформа', Connection: 'Соединение', Integrity: 'Целостность', Migrations: 'Миграции',
  'Session secret': 'Секрет сессий', 'Backup key strength': 'Стойкость ключа копий', 'HTTPS mode': 'Режим HTTPS', 'HTTP to HTTPS': 'Переход с HTTP на HTTPS', 'Cleanup jobs': 'Задачи очистки', 'Step-up confirmation': 'Повторное подтверждение', 'Session secret age': 'Возраст секрета сессий', 'TOTP key age': 'Возраст ключа TOTP', 'Backup key age': 'Возраст ключа копий',
  'Port availability': 'Порт', 'Process user': 'Пользователь процесса', 'Administrators: second factor': 'Администраторы: второй фактор', 'Host-name check': 'Проверка имени сайта (Host)', 'TOTP encryption key': 'Ключ шифрования TOTP', 'Audit seal': 'Печать журнала аудита', 'Erasure ledger': 'Журнал стираний',
  'PostgreSQL TLS': 'PostgreSQL: шифрование', 'Process supervisor': 'Перезапуск при падении', 'Supervisor control files': 'Файлы управления надсмотрщика', 'Module allow-list': 'Список разрешённых модулей', 'Application integrity': 'Целостность файлов приложения',
  'Internet exposure: TLS': 'Выход в интернет: TLS', 'Internet exposure: administration': 'Выход в интернет: админка', 'Internet exposure: registration': 'Выход в интернет: регистрация', 'Internet exposure: encryption keys': 'Выход в интернет: ключи шифрования', 'Internet exposure: session cookie': 'Выход в интернет: cookie сессии',
  'Storage settings': 'Места хранения', 'Backup on another host': 'Копия на другом сервере', 'Logs off the host': 'Логи вне сервера', 'Audit journal off the host': 'Журнал аудита вне сервера', 'Backup key location': 'Где лежит ключ копий',
  'Program: rclone': 'Программа rclone', 'Program: ffprobe': 'Программа ffprobe', 'Package: PostgreSQL driver': 'Драйвер PostgreSQL',
  'Last backup': 'Последняя копия', 'Audit chain check': 'Проверка цепочки аудита', 'Audit archive': 'Архив аудита', 'Administration address': 'Адрес администрирования', 'Administration listener': 'Порт администрирования',
  'Proxy trust': 'Доверие прокси', 'Listen address': 'Адрес прослушивания', 'Uploads on PostgreSQL': 'Загрузки при PostgreSQL', 'TLS on cluster nodes': 'TLS на узлах кластера', 'Database on a network drive': 'База на сетевом диске', 'Role on the built-in database': 'Роль на встроенной базе', 'Site address': 'Адрес сайта', Heap: 'Память (heap)', 'Event loop': 'Цикл событий', 'E-mail': 'Почта',
  'SMTP reachable': 'Сервер SMTP доступен', 'SMTP certificate check': 'Проверка сертификата SMTP', 'SMTP encryption': 'Шифрование SMTP',
  'Sender domain': 'Домен отправителя', 'SPF/DMARC': 'SPF/DMARC', Certificate: 'Сертификат', 'Certificate trust': 'Доверие к сертификату',
  'Dependency vulnerabilities': 'Уязвимости зависимостей', 'Node.js security releases': 'Выпуски безопасности Node.js',
  Data: 'Данные', Backups: 'Копии', 'Backup directory': 'Каталог копий',
};

const SEV = { critical: 'критическая', high: 'высокая', moderate: 'средняя', low: 'низкая' };
const sev = (s) => SEV[s] ?? s;

/** [pattern, replacement]: a string with $1.. or a function of the match groups. */
const MESSAGES = [
  [/^not used \(in-memory database\)$/, 'не используется (база в памяти)'],
  [/^writable, outside the backup folders$/, 'доступен для записи, лежит вне папок резервных копий'],
  [/^the erasure ledger is not writable: (.*) - an erase would stay partial$/, 'журнал стираний недоступен для записи: $1 — стирание останется частичным'],
  [/^the erasure ledger lies inside a backup folder \((.*)\): a restore would bring back an old ledger - keep it outside$/, 'журнал стираний лежит внутри папки резервных копий ($1): при восстановлении вернётся старый журнал — храните его вне этой папки'],
  [/^readable by other users: (.*) \(chmod 700 for the folder, 600 for the tokens\)$/, 'доступно другим пользователям: $1 (папке нужно chmod 700, файлам секретов 600)'],
  [/^the control folder and the token files are private to the service user$/, 'папка управления и файлы секретов доступны только пользователю службы'],
  [/^control folder (.*): on Windows give access only to the service account.*$/, 'папка управления $1: на Windows дайте доступ только учётной записи службы (icacls); защищает канал и секрет внутри'],
  [/^the integrity lock is off: a changed or added.*$/, 'контроль целостности выключен: изменённый или добавленный файл приложения останется незамеченным; подпишите файлы (`integrity lock`) и поставьте security.integrity.mode = enforce'],
  [/^the integrity lock is off \((\S+)\); recommended in production$/, 'контроль целостности выключен ($1); в рабочем режиме его рекомендуется включить'],
  [/^(\d+) files match the list signed (\S+) \(key (\S+)\)$/, 'файлов совпадает со списком, подписанным $2 (ключ $3): $1'],
  [/^files match, but the mode is "warn".*$/, 'файлы совпадают, но режим «warn»: поставьте security.integrity.mode = enforce'],
  [/^the allow-list is off: a changed configuration.*$/, 'список разрешённого выключен: изменённые настройки могут незаметно включить любой модуль или интеграцию; создайте ключи (`allowlist keygen`), подпишите (`allowlist sign`) и поставьте security.allowlist.mode = enforce'],
  [/^the allow-list is off \((\S+)\); recommended in production$/, 'список разрешённого выключен ($1); в рабочем режиме его рекомендуется включить'],
  [/^everything switched on is approved by the manifest signed (\S+) \(key (\S+)\)$/, 'всё включённое утверждено списком, подписанным $1 (ключ $2)'],
  [/^everything switched on is approved, but the mode is "warn".*$/, 'всё включённое утверждено, но режим «warn»: поставьте security.allowlist.mode = enforce, чтобы несовпадение останавливало приложение'],
  [/^the journal is kept on this host only \(in the database( and in .*)?\); set audit.offsite.enabled and list a remote place in audit.offsite.targets$/, (m) => `журнал хранится только на этом сервере (в базе данных${m[1] ? m[1].replace(' and in ', ' и в ') : ''}); включите audit.offsite.enabled и укажите внешнее место в audit.offsite.targets`],
  [/^(\d+) problem\(s\): (.*)$/, 'проблем: $1: $2'],
  [/^runs in a container: make sure the restart policy.*$/, 'работает в контейнере: проверьте, что политика перезапуска unless-stopped или always (docker-compose: restart: unless-stopped)'],
  [/^restarted by (\S+) if the process dies$/, 'при падении процесс перезапускает $1'],
  [/^nothing restarts the application if it dies.*$/, 'при падении приложение никто не перезапустит: запустите его как службу (systemd или NSSM; готовый файл печатает `service print --kind systemd|nssm`, см. главу «Эксплуатация» руководства)'],
  [/^no supervisor \((\S+)\): needed in production$/, 'службы-надсмотрщика нет ($1): в рабочем режиме она нужна'],
  [/^connection ok$/, 'соединение установлено'],
  [/^the environment variables are set$/, 'переменные окружения заданы'],
  [/^environment variable (.*) is not set: the integration cannot connect.*$/, 'переменная окружения $1 не задана: интеграция не сможет подключиться (задайте её для службы и перезапустите)'],
  [/^(?:the address uses|addresses use) plain http \((.*)\): (the password|the token) travels unencrypted, use https$/, (m) => `адрес без шифрования (http; ${m[1] === 'only a local address works' ? 'работает только локальный адрес' : 'разрешено через allowHttpHosts'}): ${m[2] === 'the password' ? 'пароль' : 'токен'} идёт по сети открыто, используйте https`],
  [/^the address uses https$/, 'адрес использует https'],
  [/^cannot be checked until the secrets are set$/, 'нельзя проверить, пока не заданы секреты'],
  [/^cannot be checked here: no database given$/, 'здесь проверить нельзя: не передана база данных'],
  [/^the application is not authorized yet: "app integrations oauth-url --id (\S+)", or the «Authorize» button in the administration panel$/, 'приложение ещё не авторизовано: `app integrations oauth-url --id $1` или кнопка «Авторизовать» в админке'],
  [/^the refresh token has run out: authorize the application again$/, 'срок refresh-токена истёк: авторизуйте приложение заново'],
  [/^the refresh token ends in (\d+) days unless the integration is used.*$/, 'refresh-токен закончится через $1 дн., если интеграцией не пользоваться (каждое обращение продлевает): авторизуйте заново или сделайте вызов'],
  [/^(.*), refresh token valid for (\d+) more days$/, '$1, refresh-токен действует ещё $2 дн.'],
  [/^cannot read the stored tokens: (.*)$/, 'не удалось прочитать сохранённые токены: $1'],
  [/^the application is open to the internet with a self-signed certificate.*$/, 'приложение открыто в интернет с самоподписанным сертификатом: нужен настоящий сертификат (https.mode standalone) или TLS-прокси впереди (https.mode "reverse-proxy")'],
  [/^behind a reverse proxy but trustProxy is off.*$/, 'приложение за прокси, но trustProxy выключен: все запросы выглядят как адрес прокси, и автобан забанит сам прокси; задайте server.trustProxy'],
  [/^TLS is terminated by the proxy, which is trusted for forwarded headers$/, 'TLS завершает прокси, ему доверяют заголовки X-Forwarded-*'],
  [/^TLS with the application's own certificate$/, 'TLS с собственным сертификатом приложения'],
  [/^the panel is limited to server\.admin\.allowedNets$/, 'админка ограничена сетями server.admin.allowedNets'],
  [/^the panel has its own listener$/, 'у админки свой слушатель'],
  [/^the administration panel is reachable from the internet.*$/, 'админка доступна из интернета: задайте server.admin.allowedNets (или server.admin.port за VPN)'],
  [/^self-registration is open without e-mail confirmation.*$/, 'саморегистрация открыта без подтверждения почты: боты будут создавать учётные записи; включите requireEmailConfirmation'],
  [/^self-registration needs a confirmed e-mail address$/, 'саморегистрация требует подтверждённой почты'],
  [/^the connection is encrypted$/, 'соединение зашифровано'],
  [/^the database is on this machine \(TLS is not needed\)$/, 'база данных на этой же машине (TLS не нужен)'],
  [/^cannot read the connection string from (\S+); check that the variable is set$/, 'не удалось прочитать строку подключения из $1: проверьте, что переменная задана'],
  [/^cannot tell where the database is; set database\.url to env:NAME and database\.ssl to true$/, 'не удаётся определить, где база данных: задайте database.url как env:ИМЯ и database.ssl = true'],
  [/^the connection to (\S+) is not encrypted - set database\.ssl to true \(or sslmode=require in the connection string\)$/, 'соединение с $1 не зашифровано: задайте database.ssl = true (или sslmode=require в строке подключения)'],
  [/^integrity OK$/, 'целостность в порядке'],
  [/^(\d+) applied, 0 pending$/, '$1 применено, ожидающих нет'],
  [/^(\d+) pending - run `migrate`$/, '$1 ожидают применения: выполните `migrate`'],
  [/^v([\d.]+) \(requires >=(\d+)\.0\.0\)$/, 'v$1 (нужна версия $2.0.0 или новее)'],
  [/^(.+) does not exist yet \(created by the first backup\)$/, '$1 ещё нет (появится при первой копии)'],
  [/^(.+) does not exist$/, '$1 не существует'],
  [/^(.+) writable$/, '$1: запись возможна'],
  [/^(.+) exists but is not writable$/, '$1 существует, но запись невозможна'],
  [/^auth\.sessionSecret is missing or shorter than 16 characters$/, 'auth.sessionSecret не задан или короче 16 символов'],
  [/^auth\.sessionSecret is a known placeholder value - replace it before going live$/, 'auth.sessionSecret — известное значение-заглушка: замените его до запуска в работу'],
  [/^auth\.sessionSecret looks guessable \((.+)\) - generate one with "secret generate"$/, 'auth.sessionSecret похож на подбираемый ($1): создайте новый командой «secret generate»'],
  [/^the cookie is named __Host-das_session$/, 'cookie называется __Host-das_session'],
  [/^auth\.hostCookiePrefix is off: .*$/, 'auth.hostCookiePrefix выключен: соседний поддомен или обычный HTTP могут подложить или перезаписать cookie сессии — не задавайте параметр (профиль включит его) или поставьте true'],
  [/^the TOTP key is separate from the session secret$/, 'ключ TOTP отделён от секрета сессий'],
  [/^new journal rows are sealed with a key kept outside the database$/, 'новые записи журнала запечатываются ключом, который хранится вне базы'],
  [/^audit\.sealKey is not set: .*$/, 'audit.sealKey не задан: тот, кто может писать в базу, способен переписать журнал и пересчитать цепочку хэшей. Создайте ключ командой «secret generate» и задайте audit.sealKey (DAS_AUDIT_SEAL_KEY)'],
  [/^auth\.totpEncryptionKey is not set: the second-factor key is derived .*$/, 'auth.totpEncryptionKey не задан: ключ второго фактора выводится из секрета сессий, поэтому утечка одного секрета раскрывает оба. Создайте ключ командой «secret generate» и задайте auth.totpEncryptionKey (DAS_TOTP_KEY)'],
  [/^auth\.totpEncryptionKey is not set: .*$/, 'auth.totpEncryptionKey не задан: ключ TOTP выводится из секрета сессий, и смена этого секрета отключит вход со вторым фактором у всех — создайте ключ командой «secret generate»'],
  [/^the backup passphrase looks guessable \((.+)\) - .*$/, 'фраза шифрования копий похожа на подбираемую ($1): копии покидают сервер, и слабая фраза — единственная защита; создайте новую командой «secret generate»'],
  [/^configured, not a known placeholder$/, 'задан, не является известной заглушкой'],
  [/^self-signed in production - fine for internal tools, confirm this is intentional$/, 'самоподписанный сертификат в рабочей среде: для внутренних инструментов допустимо, убедитесь, что это намеренно'],
  [/^behind a reverse proxy: the proxy must redirect port 80 to HTTPS$/, 'за обратным прокси: прокси должен перенаправлять порт 80 на HTTPS'],
  [/^no plain-HTTP redirect listener \(server\.httpRedirectPort is off\): someone typing http:\/\/ gets a refused connection instead of a redirect$/, 'нет слушателя для перенаправления с HTTP (server.httpRedirectPort выключен): при вводе http:// соединение будет отклонено вместо перенаправления'],
  [/^the redirect port (\d+) equals the HTTPS port$/, 'порт перенаправления $1 совпадает с портом HTTPS'],
  [/^http on (\d+) redirects to https on (\d+)$/, 'http на порту $1 перенаправляет на https на порту $2'],
  [/^(.+) is free: this application is not listening on its configured port$/, '$1 свободен: приложение не слушает настроенный порт'],
  [/^(.+) in use by this application$/, '$1 занят этим приложением'],
  [/^(.+) available$/, '$1 свободен'],
  [/^(.+) already in use \(expected if the server is already running\)$/, '$1 уже занят (это нормально, если сервер уже запущен)'],
  [/^running as root - run the service as an unprivileged user \(a flaw in the application would then own the machine\)$/, 'процесс запущен от root: запускайте службу от непривилегированного пользователя (иначе уязвимость приложения отдаст всю машину)'],
  [/^(.+) has mode (\d+) - readable by other users; use (\d+)$/, '$1 имеет права $2 и доступен другим пользователям; задайте $3'],
  [/^(\d+) of (\d+) have an authenticator$/, 'у $1 из $2 есть аутентификатор'],
  [/^(\d+) of (\d+) administrators have no authenticator - enable two-factor sign-in$/, 'у $1 из $2 администраторов нет аутентификатора: включите вход со вторым фактором'],
  [/^every backup stays on this host: .*$/, 'все копии остаются на этом сервере: сбой диска или взлом унесёт данные вместе с копиями; добавьте место типа sftp, s3, webdav, rclone или mount в storage.targets и укажите его в backup.targets'],
  [/^a copy goes to (.+)$/, 'копия уходит на: $1'],
  [/^logs stay on this host: .*$/, 'логи остаются на этом сервере: тот, кто взломает его, сотрёт следы; добавьте приёмник syslog или http в logging.sinks'],
  [/^logs are also sent to another host$/, 'логи уходят и на другой сервер'],
  [/^the journal is kept in the database and in (.+) on this host only - .*$/, 'журнал хранится только на этом сервере (база и $1); включите audit.offsite.enabled и укажите удалённое место в audit.offsite.targets'],
  [/^nothing has been sent yet(?:; last error: (.+))?$/, (m) => `ничего ещё не отправлено${m[1] ? `; последняя ошибка: ${m[1]}` : ''}`],
  [/^the last successful send was (\d+) days ago \(more than (\d+)\)(?:; last error: (.+))?$/, (m, d, l, e) => `последняя успешная отправка ${d} дн. назад (больше ${l})${e ? `; последняя ошибка: ${m[1]}` : ''}`],
  [/^last successful send (\d+) days ago$/, 'последняя успешная отправка $1 дн. назад'],
  [/^the key file (.+) lies inside the backup folder (.+): .*$/, 'файл ключа $1 лежит внутри папки копий $2: кто получит копии, получит и ключ; перенесите его в другое место'],
  [/^no encryption key is set while copies leave this host - .*$/, 'ключ шифрования не задан, а копии покидают сервер: задайте backup.encryptionKey (DAS_BACKUP_KEY или DAS_BACKUP_KEY_FILE) и храните его отдельно от копий'],
  [/^the key file is outside the backup folders$/, 'файл ключа лежит вне папок копий'],
  [/^the key comes from the settings, not from a file next to the copies$/, 'ключ берётся из настроек, а не из файла рядом с копиями'],
  [/^"(.+)" does not start, but a storage place uses it - .*$/, '«$1» не запускается, а место хранения его использует: установите rclone (https://rclone.org/install/, исходный код https://github.com/rclone/rclone) или укажите полный путь в config.binary'],
  [/^media is on but media\.ffprobePath is not set: .*$/, 'медиа включено, но media.ffprobePath не задан: файлы принимаются без проверки (длительность, кодеки); чтобы проверять, установите ffmpeg (https://ffmpeg.org/download.html) и укажите путь'],
  [/^(.+) does not start - install ffmpeg \(https:\/\/ffmpeg\.org\/download\.html\) or correct media\.ffprobePath$/, '$1 не запускается: установите ffmpeg (https://ffmpeg.org/download.html) или исправьте media.ffprobePath'],
  [/^starts$/, 'запускается'],
  [/^installed$/, 'установлен'],
  [/^missing: (.+) - run "npm install @das-forge\/db-postgres pg" .*$/, 'не хватает: $1; выполните «npm install @das-forge/db-postgres pg» (сервер PostgreSQL: https://www.postgresql.org/download/)'],
  [/^rotated (.+), (\d+) old files kept(?:, older than (\d+) days deleted)?$/, (m) => `файл заменяется ${m[1].replace(/at (\d+) MB/, 'при $1 МБ').replace(/every (\d+) days/, 'каждые $1 дн.').replace(' and ', ' и ')}; старых файлов хранится: ${m[2]}${m[3] ? `; старше ${m[3]} дн. удаляются` : ''}`],
  [/^the file is never rotated and grows until the disk is full - .*$/, 'файл никогда не ротируется и растёт, пока не заполнит диск: задайте maxBytes (например 52428800) или rotateDays, а также keep и maxAgeDays в этой записи logging.sinks'],
  [/^no backup run is recorded yet$/, 'ни одной копии пока не записано'],
  [/^the application listens on every network interface \((.+)\) and no proxy is trusted: .*$/, (m) => `приложение слушает все сетевые интерфейсы (${m[1]}), прокси не доверенный: любой из этих сетей достучится напрямую - привяжите к одному адресу или поставьте перед ним файрвол или обратный прокси`],
  [/^the built-in database file (.+) is on a network drive \((.+)\): .*$/, (m) => `файл встроенной базы ${m[1]} лежит на сетевом диске (${m[2]}): блокировки файла там ненадёжны, базу можно повредить - держите её на локальном диске или возьмите PostgreSQL для нескольких машин`],
  [/^the built-in database file is on a local disk$/, 'файл встроенной базы лежит на локальном диске'],
  [/^https\.mode is "self-signed" with PostgreSQL: .*$/, () => 'https.mode = "self-signed" при PostgreSQL: каждый узел выпустит свой сертификат — завершайте TLS на балансировщике (https.mode "reverse-proxy" + trustProxy) или дайте всем узлам один сертификат (standalone)'],
  [/^server\.role is "(.+)" on the built-in database: .*$/, (m) => `server.role = "${m[1]}" на встроенной базе: процессы с разными ролями работают только на ОДНОЙ машине (у них один файл); для нескольких машин нужен PostgreSQL`],
  [/^uploaded files go to the shared place "(.+)"$/, (m) => `загруженные файлы идут в общее место «${m[1]}»`],
  [/^uploaded files stay in a folder of this machine: .*$/, 'загруженные файлы лежат в папке этой машины: второй узел их не увидит - задайте uploads.target (id из storage.targets: общая папка, S3, WebDAV, SFTP) или не обращайте внимания при одном узле'],
  [/^every interface, behind a trusted proxy$/, 'все интерфейсы, за доверенным прокси'],
  [/^the application listens on (.+)$/, (m) => `приложение слушает ${m[1]}`],
  [/^email\.baseUrl uses the IP address (.+): links in mails.*$/, (m) => `email.baseUrl указывает IP-адрес ${m[1]}: ссылки в письмах, сертификат и проверка Host ломаются при переезде сервера - используйте доменное имя (переезд тогда это восстановление копии и новая запись DNS)`],
  [/^unknown Host names get 421 \(known: (.+)\)$/, (m) => `чужие имена получают ответ 421 (известны: ${m[1] === 'localhost only' ? 'только localhost' : m[1]})`],
  [/^server\.hostCheck is off - .*$/, 'server.hostCheck выключен: укажите allowedHosts (или email.baseUrl) и значение "auto"'],
  [/^no site name is set, so any Host is let through.*$/, 'имя сайта не задано, поэтому любой Host пропускается и только записывается в журнал: добавьте имя сайта в server.allowedHosts (или задайте email.baseUrl), проверка включится сама'],
  [/^(\d+) h ago \(more than (\d+) h\) - is the automatic backup on\?$/, '$1 ч назад (больше $2 ч): включено ли автоматическое копирование?'],
  [/^last verified (\d+) h ago \(more than (\d+) h\)$/, 'последняя проверка $1 ч назад (больше $2 ч)'],
  [/^(\d+) h ago$/, '$1 ч назад'],
  [/^the panel has its own listener \((.+)\) and is not served on the application's address$/, 'у панели свой слушатель ($1), на адресе приложения её нет'],
  [/^the application listens on the loopback address only$/, 'приложение слушает только адрес этой же машины'],
  [/^the administration panel is served on the application's address; set server\.admin\.port to give it a listener of its own \(default 127\.0\.0\.1\)$/, 'панель администрирования доступна на адресе приложения: задайте server.admin.port, чтобы у неё был свой слушатель (по умолчанию 127.0.0.1)'],
  [/^trustProxy is true: any client can forge X-Forwarded-For unless the application port is reachable only from the proxy; prefer a list of proxy addresses$/, 'trustProxy равен true: любой клиент может подделать X-Forwarded-For, если порт приложения доступен не только прокси; лучше указать список адресов прокси'],
  [/^trustProxy is set but https\.mode is "(.+)" - a trusted proxy normally means "reverse-proxy"$/, 'trustProxy задан, но https.mode равен «$1»: доверенный прокси обычно означает «reverse-proxy»'],
  [/^https\.mode is "reverse-proxy" but trustProxy is off: client addresses \(rate limit, bans, audit\) will all be the proxy's$/, 'https.mode равен «reverse-proxy», а trustProxy выключен: все адреса клиентов (лимиты, баны, аудит) будут адресом прокси'],
  [/^a proxy is trusted for forwarded headers$/, 'прокси доверен для заголовков пересылки'],
  [/^(\d+) registered \((.*)\)$/, '$1 зарегистрировано ($2)'],
  [/^standard cleanup jobs are not registered: .*$/, 'стандартные задачи очистки не подключены: сессии, журнал, почта и токены растут без предела (scheduler.registerStandardJobs)'],
  [/^creation date not recorded \(security\.secretsRotation\)$/, 'дата создания не записана (security.secretsRotation)'],
  [/^(\d+) days old \(more than (\d+)\) - rotate the key$/, 'возраст $1 дн. (больше $2) - замените ключ'],
  [/^(\d+) days old$/, 'возраст $1 дн.'],
  [/^dangerous administration actions run without a fresh confirmation \(security\.stepUp\.enabled is false\)$/, 'опасные действия администратора выполняются без повторного подтверждения (security.stepUp.enabled выключено)'],
  [/^forwarded headers are not trusted$/, 'заголовкам пересылки не доверяют'],
  [/^(\d+)% of the heap limit is used$/, 'использовано $1% предела памяти'],
  [/^(\d+)% of the heap limit$/, '$1% предела памяти'],
  [/^timer fired (\d+) ms late - something blocks the loop$/, 'таймер сработал с опозданием на $1 мс: что-то блокирует цикл событий'],
  [/^(\d+) ms drift$/, 'отклонение $1 мс'],
  [/^disabled \(email\.enabled is false\)$/, 'выключена (email.enabled равен false)'],
  [/^smtp\.rejectUnauthorized is false: the server certificate is not verified$/, 'smtp.rejectUnauthorized равен false: сертификат сервера не проверяется'],
  [/^smtp\.requireTLS is false: credentials and mail may travel unencrypted$/, 'smtp.requireTLS равен false: пароли и письма могут идти без шифрования'],
  [/^cannot find a domain in email\.from \((.*)\)$/, 'в email.from не найден домен ($1)'],
  [/^(.+): SPF and DMARC are published$/, '$1: записи SPF и DMARC опубликованы'],
  [/^could not check DNS for (.+) \((.+)\)$/, 'не удалось проверить DNS для $1 ($2)'],
  [/^SPF record is missing for (.+)$/, 'для $1 нет записи SPF'],
  [/^SPF for (.+) does not end with -all or ~all \(anyone may be allowed to send\)$/, 'SPF для $1 не заканчивается на -all или ~all (отправлять почту может кто угодно)'],
  [/^DMARC record is missing for (.+) \(recommended: p=quarantine at least\)$/, 'для $1 нет записи DMARC (рекомендуется минимум p=quarantine)'],
  [/^DMARC policy for (.+) is "(.+)" \(recommended: quarantine or reject\)$/, 'политика DMARC для $1: «$2» (рекомендуется quarantine или reject)'],
  [/^no certificate at (.+) - run `cert generate`$/, 'сертификата нет по пути $1: выполните `cert generate`'],
  [/^expired (\d+) day\(s\) ago - run `cert renew`$/, 'истёк $1 дн. назад: выполните `cert renew`'],
  [/^expires in (\d+) day\(s\) - run `cert renew`$/, 'истекает через $1 дн.: выполните `cert renew`'],
  [/^valid \(expires in (\d+) days\)$/, 'действителен (истекает через $1 дн.)'],
  [/^self-signed - not trusted by default in browsers \(see `cert trust`\)$/, 'самоподписанный: браузеры по умолчанию ему не доверяют (см. `cert trust`)'],
  [/^(\d+) packages checked: (.+)$/, (m) => `проверено пакетов: ${m[1]}: ${m[2]}`.replace(/no known vulnerabilities/, 'известных уязвимостей нет').replace(/(\d+) (critical|high|moderate|low)\b/g, (_, n, s) => `${n} ${sev(s)}`).replace(/, (\d+) accepted/, ', принято к сведению: $1').replace(/\(data from (.+?); (.+?)\)/, '(данные от $1; $2)')],
  [/^(critical|high|moderate|low): (.+)$/, (m) => `${sev(m[1])}: ${m[2]}`],
  [/^not checked: (.+)$/, 'не проверено: $1'],
  [/^(.+) is behind (.+), a release of the same line with security fixes: update Node\.js$/, '$1 отстаёт от $2, выпуска той же ветки с исправлениями безопасности: обновите Node.js'],
  [/^(.+): no newer security release in line (\d+)\.x$/, '$1: новее выпусков безопасности в ветке $2.x нет'],
];

const PREFIX_NAMES = [[/^Integration (\S+): secrets$/, 'Интеграция $1: секреты'], [/^Integration (\S+): transport$/, 'Интеграция $1: канал связи'], [/^Integration (\S+): authorization$/, 'Интеграция $1: авторизация'], [/^Log file size: (.+)$/, 'Размер файла журнала: $1'], [/^Permissions: (.+)$/, 'Права доступа: $1'], [/^Audit send: (.+)$/, 'Отправка аудита: $1']];

function apply(rules, text) {
  for (const [re, to] of rules) {
    const m = re.exec(text);
    if (m) return typeof to === 'function' ? to(m) : text.replace(re, to);
  }
  return null;
}

export function localizeName(name, locale) {
  if (locale !== 'ru') return name;
  return NAMES[name] ?? apply(PREFIX_NAMES, name) ?? name;
}

export function localizeMessage(message, locale) {
  if (locale !== 'ru') return message;
  return apply(MESSAGES, String(message)) ?? message;
}

export function localizeCategory(name, locale) {
  return locale === 'ru' ? CATEGORIES[name] ?? name : name;
}

/** Same report shape, texts translated; the input is not modified. */
export function localizeDoctor(result, locale) {
  if (locale !== 'ru') return result;
  return {
    ...result,
    categories: result.categories.map((c) => ({
      ...c,
      name: localizeCategory(c.name, locale),
      checks: c.checks.map((k) => ({ ...k, name: localizeName(k.name, locale), message: localizeMessage(k.message, locale) })),
    })),
  };
}

/** For the coverage test: every English name and category that has a rule. */
export const DOCTOR_NAMES = Object.keys(NAMES);
export const DOCTOR_CATEGORIES = Object.keys(CATEGORIES);
