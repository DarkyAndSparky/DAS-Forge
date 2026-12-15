import { readFileSync, existsSync } from 'node:fs';
import { readCoreDependencies, DEPENDENCY_PURPOSE } from './dependencies.js';
import { fetchErrorText } from '../health/checks/dependencies.js';
import { localizeDoctor } from '../health/localize.js';
import { supportBundleBuffer } from '../health/support-bundle.js';
import { pickTexts } from '../i18n/overrides.js';
import { timeHtml } from '../ui/time.js';
import path from 'node:path';
import { logAsync } from '../audit/async.js';
import { contextFromRequest } from '../audit/context.js';
import { readForm, emptyRow } from './sections.js';
import { LogLimitsError } from '../logs/limits-store.js';
import { pageParams, pagerFor } from './paging.js';
import { checkForUpdate, updatePlan } from '../updates/index.js';

const CORE_VERSION = (() => { try { return JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')).version; } catch { return null; } })();

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

const L = {
  ru: {
    emptyBackups: 'Копий пока нет. Нажмите «Запустить копию сейчас».', emptyUsers: 'Никого не найдено. Измените запрос или создайте пользователя выше.',
    maintenance: 'Режим обслуживания', mOn: 'включён', mOff: 'выключен', mMessage: 'Сообщение для посетителей (необязательно)', mUntil: 'Ожидаемое окончание, UTC (необязательно)',
    mEnable: 'Включить режим обслуживания', mDisable: 'Выключить', mHint: 'Пока режим включён, все, кроме администраторов, видят страницу «Ведутся технические работы» (код 503). Вход, проверка состояния и логотип остаются доступными. Время окончания только показывается посетителям, само режим не выключается.', mSince: 'Включён', mBy: 'Кем',
    announcement: 'Объявление', aMessage: 'Текст объявления (до 300 символов)', aLevel: 'Важность', aInfo: 'Информация', aWarning: 'Предупреждение', aCritical: 'Важно (нельзя скрыть)', aUntil: 'Показывать до, UTC (необязательно)', aPublish: 'Опубликовать', aClear: 'Снять объявление', aNone: 'Объявления нет', aOn: 'показывается', aExpired: 'срок вышел', aHint: 'Короткая строка вверху страниц приложения: например, о плановых работах. Читатель может скрыть её крестиком (кроме «Важно»); после смены текста она появится снова. По окончании срока пропадает сама.', aPreview: 'Сейчас', a_MESSAGE_REQUIRED: 'Введите текст объявления', a_MESSAGE_TOO_LONG: 'Текст длиннее 300 символов', a_CONFLICT: 'Объявление уже изменил другой администратор. Страница обновлена, повторите правку', a_LEVEL_INVALID: 'Неизвестная важность', a_UNTIL_INVALID: 'Некорректная дата окончания',
    e_MESSAGE_TOO_LONG: 'Сообщение длиннее 500 символов', e_UNTIL_INVALID: 'Некорректная дата окончания',
    storage: 'Хранилища', stFlows: 'Куда что уходит', stPlaces: 'Места хранения', stOffsite: 'Журнал аудита на других серверах', stIssues: 'Ошибки настройки',
    stStream: 'Поток', stPlacesCol: 'Места', stOffHost: 'Копия вне сервера', stYes: 'есть', stNo: 'нет: только этот сервер', stKind: 'Тип', stWhere: 'Адрес', stUsedBy: 'Кем используется',
    stRemote: 'другой сервер', stLocal: 'этот сервер', stNever: 'никогда', stTest: 'Проверить связь', stTesting: 'Результат проверки', stNoPlaces: 'Места не заданы: добавьте их в storage.targets.',
    stToolsTitle: 'Что нужно установить отдельно', stRcloneHint: 'Тип rclone запускает программу rclone: она не входит в состав, её ставят на сервер отдельно.', stRcloneInstall: 'Установка', stRcloneRepo: 'Исходный код', stRcloneDocs: 'Как настроить remote (rclone config)', stRcloneUse: 'После установки выполните «rclone config» от имени пользователя, под которым работает сервис, затем проверьте место кнопкой «Проверить связь».',
    stNoOffsite: 'Копирование журнала на другие серверы выключено (audit.offsite).', stUpTo: 'Дошло до записи №', stBehind: 'Отстаёт на', stPassed: 'успешно', stFailed: 'сбой', stEditHint: 'Места меняются в файле настроек (storage.targets): изменение адреса или пароля из веб-интерфейса дало бы тому, кто взломает вход в админку, возможность перенаправить копии.',
    stBackup: 'Резервные копии', stAuditArchive: 'Архив аудита (папка)', stAuditOffsite: 'Аудит на другие серверы', stLogs: 'Логи', stNone: 'не настроено', stOff: 'выключено',
    stepConnect: 'Подключение', stepWrite: 'Запись файла', stepList: 'Файл виден в списке', stepRead: 'Чтение и сравнение', stepDelete: 'Удаление проверочного файла', stepFind: 'Поиск места',
    users: 'Пользователи', backups: 'Резервные копии', logs: 'Логи', about: 'О системе', username: 'Логин', email: 'E-mail', role: 'Роль',
    status: 'Статус', active: 'активен', disabled: 'отключён', mfa: 'MFA', disable: 'Отключить', enable: 'Включить', search: 'Поиск',
    find: 'Найти', total: 'Всего', created: 'Создан', done: 'Готово', bad: 'Не удалось', file: 'Файл', size: 'Размер', dest: 'Хранилище',
    date: 'Дата', run: 'Запустить копию сейчас', none: 'нет данных', sink: 'Приёмник', sent: 'Отправлено', dropped: 'Потеряно',
    spilled: 'В резервный файл', queued: 'В очереди', failures: 'Сбоев', lastError: 'Последняя ошибка', lastOk: 'Последний успех',
    target: 'Куда пишет', filter: 'Что принимает', state: 'Состояние', stOk: 'работает', stFailing: 'сбой, копится очередь', stLosing: 'теряет строки', allStreams: 'все потоки', testRun: 'Проверить приёмники', testHint: 'Тестовая строка уйдёт в каждый приёмник напрямую, в обход фильтров; результат покажем здесь. Адреса и ключи приёмников задаются в конфигурации (logs.sinks), из интерфейса они не меняются.', testResult: 'Результат проверки', testOk: 'доставлено', testFail: 'не доставлено', sinksHint: 'Приёмники и их фильтры задаются в конфигурации (logs.sinks); изменение требует перезапуска.',
    limTitle: 'Пределы файловых журналов', limHint: 'Размер, глубина и срок хранения журналов, которые пишутся в файл. Изменения действуют без перезапуска (в течение получаса); 0 выключает предел. Значения из файла настроек остаются запасными: «Вернуть» убирает правку.', limFile: 'Файл', limMb: 'Размер файла, МБ', limKeep: 'Старых файлов', limRotate: 'Заменять каждые, дн.', limAge: 'Хранить не дольше, дн.', limSave: 'Сохранить', limReset: 'Вернуть из настроек', limChanged: 'изменено в админке', limDefault: 'из файла настроек', limSaved: 'Пределы сохранены.', limRestored: 'Пределы возвращены к значениям из файла настроек.', limBad: 'Значения не приняты: нужны целые числа (размер до 1 000 000 МБ, файлов до 100, дней до 3650).',
    noSinks: 'Приёмники логов не настроены (вывод идёт только в stdout).', app: 'Приложение', core: 'Ядро', node: 'Node.js',
    platform: 'Платформа', deps: 'Зависимости', pkg: 'Пакет', range: 'Требуется', installed: 'Установлена', depState: 'Состояние', latest: 'Последняя',
    groupApp: 'Зависимости приложения', groupCore: 'Зависимости ядра (@das-forge/core)', purpose: 'Назначение', peerTag: 'peer', optTag: 'необязательна', notInstalled: 'не установлена', coreUpdHint: 'Эти пакеты входят в ядро. Новые версии в пределах разрешённого диапазона ядра ставит команда ниже (выполняется вручную на сервере, затем перезапуск); версию за пределами диапазона принесёт только новый выпуск @das-forge/core.',
    schedEvery: 'Запускать автоматически каждый день', schedAt: 'в', schedSave: 'Сохранить расписание', schedNext: 'Следующий запуск', schedOffNow: 'автоматический запуск выключен', schedCron: 'расписание из настроек', schedTz: 'время сервера', e_TIME_INVALID: 'Время нужно указать как ЧЧ:ММ',
    verify: 'Проверить', verified: 'Копия цела: архив открывается, база проходит проверку', e_VERIFY_FAILED: 'Проверка не пройдена: копия повреждена или ключ шифрования не подходит', eb_NOT_FOUND: 'Такой копии в списке нет',
    backupAuto: 'Автоматическое резервное копирование', backupRetention: 'Хранить копии, дней', backupDest: 'Места хранения', backupAutoHint: 'Копия делается по расписанию; пропущенная из-за остановки сервера копия наверстывается при запуске. Срок хранения и места хранения задаются в настройках приложения.',
    license: 'Лицензия', check: 'Проверить обновления (запрос к npm)', checked: 'Проверено', upd: 'есть обновление', ok: 'актуально',
    unknown: '—', localPkg: 'локальный пакет', offline: 'не удалось связаться с реестром',
    anonymized: 'обезличен', cancel: 'Отмена', confirmRemove: 'Подтвердить',
    warnAnon: 'Учётная запись «{u}» будет обезличена: войти под ней и вернуть данные будет нельзя. Запись останется в системе только для журнала аудита.',
    warnDelete: 'Учётная запись «{u}» будет удалена навсегда. Отменить это нельзя.', editProfile: 'Логин и e-mail', newUser: 'Новый пользователь', create: 'Создать', actions: 'Действия', changeRole: 'Сменить роль', save: 'Сохранить',
    resetPwd: 'Сбросить пароль', modeTemp: 'Временный пароль (показать один раз)', modeMail: 'Ссылка на e-mail пользователя',
    unlockLogin: 'Снять блокировку входа', unlockHint: 'Сбрасывает счётчик неудачных попыток входа этой учётной записи в работающем приложении (после слишком многих ошибок вход временно закрывается).', unlockBtn: 'Снять блокировку',
    resetMfa: 'Сбросить второй фактор', resetMfaHint: 'Удаляет приложение-аутентификатор и коды восстановления и завершает все сессии. Пользователь настроит второй фактор заново при входе. Выполняйте, только убедившись, что это действительно он.', newCodes: 'Выпустить новые коды восстановления', newCodesHint: 'Прежние коды перестанут действовать. Новые будут показаны один раз.', codesTitle: 'Новые коды восстановления', codesShown: 'Передайте коды пользователю безопасным способом. Они показаны один раз и нигде не сохранены в открытом виде.', e_NO_MFA: 'У пользователя нет второго фактора', e_NO_ACTIVE_MFA: 'Нет подтверждённого приложения-аутентификатора: коды восстановления не нужны',
    mailBanReason: 'Учётная запись отключена администратором.', mailRoleSubject: 'Изменена ваша роль', mailRoleBody: 'Администратор изменил вашу роль: {from} → {to}. Если вы этого не ожидали, свяжитесь с администратором.', mailResetSubject: 'Пароль сброшен администратором', mailResetBody: 'Администратор выдал вам временный пароль. Войдите с ним и задайте свой. Если вы этого не просили, сообщите администратору.', mailLogoutSubject: 'Вас вышли из системы', mailLogoutBody: 'Администратор завершил все ваши сессии. Войдите заново. Если вы этого не ожидали, сообщите администратору.', mailMfaSubject: 'Второй фактор сброшен', mailMfaBody: 'Администратор сбросил ваш второй фактор (приложение-аутентификатор и коды восстановления). Настройте его заново при следующем входе. Если вы этого не просили, сообщите администратору.', mailCodesSubject: 'Выпущены новые коды восстановления', mailCodesBody: 'Прежние коды восстановления больше не действуют. Новые вам передаст администратор.',
    cardTitle: 'Карточка пользователя', lastLogin: 'Последний вход', lastActivity: 'Последняя активность', pwdChanged: 'Пароль сменён', never: 'не было', factorsLbl: 'Второй фактор', factorsOn: 'включён', factorsOff: 'нет', cardSessions: 'Сессии', cardDevices: 'Устройства', cardEvents: 'Последние события', firstSeen: 'Впервые', lastSeenLbl: 'Последний раз', expiresLbl: 'Истекает', deviceLbl: 'Устройство', ipLbl: 'IP', actionLbl: 'Событие', resultLbl: 'Результат', noRows: 'нет записей', inactiveLink: 'Не входили давно', inactiveTitle: 'Давно не входили', inactiveHint: 'Активные учётные записи без входов и активности за выбранный срок (или ни разу не входившие и созданные раньше). Отключение закрывает сессии; включить обратно можно в списке пользователей.', daysLbl: 'Дней', idleLbl: 'Бездействует, дн.', disableAll: 'Отключить всех из списка', inactiveNone: 'Таких учётных записей нет', disabledN: 'Отключено учётных записей:', skippedN: 'пропущено (последний администратор или вы):', toList: 'К списку', card: 'Карточка',
    lockoutsLink: 'Блокировки входа', lockoutsTitle: 'Блокировки входа', lockoutsHint: 'Счётчики хранятся в базе (`security.lockout.persist`): перезапуск блокировки не снимает, другие процессы на той же базе их видят. Здесь видны только действующие блокировки.', lockKind: 'Тип', lockKey: 'Ключ', lockFails: 'Попыток', lockLeft: 'Осталось, с', lockNone: 'Действующих блокировок нет', lockLift: 'Снять', lockKinds: { pair: 'имя + адрес', user: 'имя', ip: 'адрес', mfa: 'второй фактор' }, lockLifted: 'Блокировка снята',
    forceOut: 'Завершить все сессии', requireChange: 'Потребовать смену пароля при следующем входе', removeUser: 'Удалить учётную запись',
    modeAnon: 'Обезличить (запись остаётся для аудита)', modeDel: 'Удалить полностью', confirmBox: 'Подтверждаю', back: 'К списку',
    tempTitle: 'Временный пароль', tempShown: 'Показан один раз и нигде не хранится. Передайте его пользователю безопасным способом: при входе потребуется выбрать новый.',
    accountCreated: 'Учётная запись создана', sessionsClosed: 'Завершено сессий', mailSent: 'Ссылка для сброса отправлена на', password: 'Пароль',
    e_NOT_FOUND: 'Пользователь не найден', e_CONFLICT: 'Запись уже изменил другой администратор. Страница обновлена, повторите правку', e_USERNAME_INVALID: 'Логин: 3–64 символа, буквы, цифры и . _ @ -', e_USERNAME_TAKEN: 'Такой логин уже занят',
    e_EMAIL_INVALID: 'Некорректный адрес e-mail', e_EMAIL_TAKEN: 'Этот e-mail принадлежит другой учётной записи', e_ROLE_INVALID: 'Недопустимая роль',
    e_LAST_ADMIN: 'Это последний активный администратор', e_SELF: 'Это действие нельзя применить к своей учётной записи',
    e_EMAIL_UNAVAILABLE: 'Почта не настроена', e_NO_EMAIL: 'У пользователя нет адреса e-mail', e_EMAIL_FAILED: 'Письмо не удалось отправить',
    e_ACCOUNT_DISABLED: 'Учётная запись отключена', e_CONFIRM: 'Нужно подтверждение', e_FORBIDDEN: 'Действие отключено',
    health: 'Состояние', hStatus: 'Статус', hDb: 'База данных', hUptime: 'Работает', hOk: 'исправно', hBad: 'есть проблема', doctor: 'Диагностика (doctor)',
    runDoctor: 'Запустить диагностику', supportBundle: 'Пакет диагностики', supportBundleHint: 'Архив для обращения в поддержку: окружение, диагностика, миграции; без данных и без секретов.', doctorNever: 'Диагностика ещё не запускалась: проверяет окружение, базу, хранилища, безопасность, сертификат и почту.', doctorAt: 'Запущена',
    sOk: 'норма', sWarn: 'предупреждение', sFail: 'ошибка', category: 'Раздел', check1: 'Проверка', result: 'Результат', updCount: 'Можно обновить пакетов', updHint: 'Команда для обновления (выполняется вручную на сервере, затем перезапуск):', updNone: 'Все пакеты актуальны.', coreUpd: 'Версия ядра', coreUpdAvail: 'Вышла новая версия ядра', coreUpdCur: 'Установлена последняя версия ядра.', coreUpdAhead: 'Установленная сборка новее опубликованной (сборка для разработки).', coreUpdUnknown: 'Не удалось проверить', coreUpdPlan: 'Порядок обновления (ничего не ставится само: команды выполняет человек)', copy: 'Копировать',
  },
  en: {
    emptyBackups: 'No backups yet. Press “Run a backup now”.', emptyUsers: 'No one found. Change the search or create a user above.',
    maintenance: 'Maintenance mode', mOn: 'on', mOff: 'off', mMessage: 'Message for visitors (optional)', mUntil: 'Expected end, UTC (optional)',
    mEnable: 'Switch maintenance mode on', mDisable: 'Switch off', mHint: 'While it is on, everyone except administrators sees the "Maintenance in progress" page (status 503). Sign-in, the health check and the logo stay available. The end time is only shown to visitors; it does not switch the mode off.', mSince: 'Switched on', mBy: 'By',
    announcement: 'Announcement', aMessage: 'Announcement text (up to 300 characters)', aLevel: 'Level', aInfo: 'Information', aWarning: 'Warning', aCritical: 'Important (cannot be dismissed)', aUntil: 'Show until, UTC (optional)', aPublish: 'Publish', aClear: 'Remove the announcement', aNone: 'No announcement', aOn: 'shown', aExpired: 'expired', aHint: 'A short line at the top of the application pages, e.g. about planned work. Readers can dismiss it with the cross (except "Important"); it comes back when the text changes. It disappears by itself when the time is up.', aPreview: 'Now', a_MESSAGE_REQUIRED: 'Enter the announcement text', a_MESSAGE_TOO_LONG: 'The text is longer than 300 characters', a_CONFLICT: 'Another administrator has changed the announcement. The page is reloaded, please repeat the change', a_LEVEL_INVALID: 'Unknown level', a_UNTIL_INVALID: 'Not a valid end date',
    e_MESSAGE_TOO_LONG: 'The message is longer than 500 characters', e_UNTIL_INVALID: 'Not a valid end date',
    storage: 'Storage', stFlows: 'Where everything goes', stPlaces: 'Storage places', stOffsite: 'Audit trail on other hosts', stIssues: 'Configuration problems',
    stStream: 'Stream', stPlacesCol: 'Places', stOffHost: 'Copy off this host', stYes: 'yes', stNo: 'no: this host only', stKind: 'Type', stWhere: 'Address', stUsedBy: 'Used by',
    stRemote: 'another host', stLocal: 'this host', stNever: 'never', stTest: 'Check the connection', stTesting: 'Check result', stNoPlaces: 'No places yet: add them to storage.targets.',
    stToolsTitle: 'What has to be installed separately', stRcloneHint: 'The rclone type runs the rclone program: it is not part of the package and must be installed on the server separately.', stRcloneInstall: 'Installation', stRcloneRepo: 'Source code', stRcloneDocs: 'How to set up a remote (rclone config)', stRcloneUse: 'After installing, run "rclone config" as the user the service runs as, then check the place with the "Check the connection" button.',
    stNoOffsite: 'Copying the audit trail to other hosts is off (audit.offsite).', stUpTo: 'Reached entry #', stBehind: 'Behind by', stPassed: 'ok', stFailed: 'failed', stEditHint: 'Places are changed in the configuration file (storage.targets): editing an address or a password from the web page would let whoever breaks into the admin login redirect the copies.',
    stBackup: 'Backups', stAuditArchive: 'Audit archive (folder)', stAuditOffsite: 'Audit trail on other hosts', stLogs: 'Logs', stNone: 'not set up', stOff: 'off',
    stepConnect: 'Connect', stepWrite: 'Write a file', stepList: 'File shows in the listing', stepRead: 'Read back and compare', stepDelete: 'Delete the test file', stepFind: 'Find the place',
    users: 'Users', backups: 'Backups', logs: 'Logs', about: 'About', username: 'Username', email: 'E-mail', role: 'Role',
    status: 'Status', active: 'active', disabled: 'disabled', mfa: 'MFA', disable: 'Disable', enable: 'Enable', search: 'Search',
    find: 'Find', total: 'Total', created: 'Created', done: 'Done', bad: 'Failed', file: 'File', size: 'Size', dest: 'Destination',
    date: 'Date', run: 'Run a backup now', none: 'no data', sink: 'Sink', sent: 'Sent', dropped: 'Dropped', spilled: 'Spilled to file',
    queued: 'Queued', failures: 'Failures', lastError: 'Last error', lastOk: 'Last success',
    target: 'Writes to', filter: 'Accepts', state: 'State', stOk: 'working', stFailing: 'failing, queue growing', stLosing: 'losing lines', allStreams: 'all streams', testRun: 'Test the sinks', testHint: 'A test line goes straight into every sink, bypassing the filters; the result is shown here. Addresses and keys are set in the configuration (logs.sinks) and are not changed from the interface.', testResult: 'Test result', testOk: 'delivered', testFail: 'not delivered', sinksHint: 'Sinks and their filters are set in the configuration (logs.sinks); a change needs a restart.',
    limTitle: 'File log limits', limHint: 'Size, depth and age of the logs written to a file. Changes apply without a restart (within half a minute); 0 switches a limit off. The values from the configuration file remain the fallback: "Restore" removes the change.', limFile: 'File', limMb: 'File size, MB', limKeep: 'Old files kept', limRotate: 'Replace every, days', limAge: 'Keep no longer than, days', limSave: 'Save', limReset: 'Restore from configuration', limChanged: 'changed in the admin', limDefault: 'from the configuration file', limSaved: 'Limits saved.', limRestored: 'Limits restored to the values from the configuration file.', limBad: 'Values rejected: whole numbers are required (size up to 1 000 000 MB, files up to 100, days up to 3650).',
    noSinks: 'No log sinks configured (output goes to stdout only).', app: 'Application', core: 'Core', node: 'Node.js',
    platform: 'Platform', deps: 'Dependencies', pkg: 'Package', range: 'Required', installed: 'Installed', depState: 'Status', latest: 'Latest',
    groupApp: 'Application dependencies', groupCore: 'Core dependencies (@das-forge/core)', purpose: 'Purpose', peerTag: 'peer', optTag: 'optional', notInstalled: 'not installed', coreUpdHint: 'These packages belong to the core. Newer versions inside the range the core allows are installed by the command below (run it by hand on the server, then restart); a version outside the range only comes with a new @das-forge/core release.',
    schedEvery: 'Run automatically every day', schedAt: 'at', schedSave: 'Save schedule', schedNext: 'Next run', schedOffNow: 'automatic run is off', schedCron: 'schedule from the configuration', schedTz: 'server time', e_TIME_INVALID: 'Enter the time as HH:MM',
    verify: 'Verify', verified: 'The backup is intact: the archive opens and the database passes the check', e_VERIFY_FAILED: 'Verification failed: the backup is damaged or the encryption key does not match', eb_NOT_FOUND: 'No such backup in the list',
    backupAuto: 'Automatic backups', backupRetention: 'Keep backups, days', backupDest: 'Destinations', backupAutoHint: 'A backup is made on schedule; one missed while the server was down is made up at start. Retention and destinations are set in the application configuration.',
    license: 'License', check: 'Check for updates (queries npm)', checked: 'Checked', upd: 'update available', ok: 'up to date',
    unknown: '—', localPkg: 'local package', offline: 'registry unreachable',
    anonymized: 'anonymized', cancel: 'Cancel', confirmRemove: 'Confirm',
    warnAnon: 'The account "{u}" will be anonymized: nobody can sign in with it and the data cannot be restored. The record stays only for the audit trail.',
    warnDelete: 'The account "{u}" will be deleted permanently. This cannot be undone.', editProfile: 'Username and e-mail', newUser: 'New user', create: 'Create', actions: 'Actions', changeRole: 'Change role', save: 'Save',
    resetPwd: 'Reset password', modeTemp: 'Temporary password (shown once)', modeMail: 'Link sent to the user\'s e-mail',
    unlockLogin: 'Lift the sign-in lock', unlockHint: 'Clears the failed sign-in counter of this account in the running application (after too many mistakes sign-in is closed for a while).', unlockBtn: 'Lift the lock',
    resetMfa: 'Reset the second factor', resetMfaHint: 'Removes the authenticator app and the recovery codes and ends every session. The user sets the second factor up again at sign-in. Do it only after making sure it really is them.', newCodes: 'Issue new recovery codes', newCodesHint: 'The old codes stop working. The new ones are shown once.', codesTitle: 'New recovery codes', codesShown: 'Hand the codes to the user in a safe way. They are shown once and are not stored in plain text.', e_NO_MFA: 'The user has no second factor', e_NO_ACTIVE_MFA: 'There is no confirmed authenticator app: recovery codes are not needed',
    mailBanReason: 'The account was disabled by an administrator.', mailRoleSubject: 'Your role was changed', mailRoleBody: 'An administrator changed your role: {from} → {to}. If you did not expect this, contact the administrator.', mailResetSubject: 'Password reset by an administrator', mailResetBody: 'An administrator issued you a temporary password. Sign in with it and choose your own. If you did not ask for this, tell the administrator.', mailLogoutSubject: 'You were signed out', mailLogoutBody: 'An administrator ended all your sessions. Sign in again. If you did not expect this, tell the administrator.', mailMfaSubject: 'Second factor reset', mailMfaBody: 'An administrator reset your second factor (authenticator app and recovery codes). Set it up again at your next sign-in. If you did not ask for this, tell the administrator.', mailCodesSubject: 'New recovery codes issued', mailCodesBody: 'Your old recovery codes no longer work. The administrator will hand you the new ones.',
    cardTitle: 'User card', lastLogin: 'Last sign-in', lastActivity: 'Last activity', pwdChanged: 'Password changed', never: 'never', factorsLbl: 'Second factor', factorsOn: 'on', factorsOff: 'none', cardSessions: 'Sessions', cardDevices: 'Devices', cardEvents: 'Recent events', firstSeen: 'First seen', lastSeenLbl: 'Last seen', expiresLbl: 'Expires', deviceLbl: 'Device', ipLbl: 'IP', actionLbl: 'Event', resultLbl: 'Result', noRows: 'no records', inactiveLink: 'Not signed in for long', inactiveTitle: 'Not signed in for long', inactiveHint: 'Active accounts with no sign-in or activity for the chosen period (or never signed in and created earlier). Disabling ends their sessions; they can be enabled again in the users list.', daysLbl: 'Days', idleLbl: 'Idle, days', disableAll: 'Disable everyone in the list', inactiveNone: 'No such accounts', disabledN: 'Accounts disabled:', skippedN: 'skipped (the last administrator or yourself):', toList: 'To the list', card: 'Card',
    lockoutsLink: 'Sign-in lockouts', lockoutsTitle: 'Sign-in lockouts', lockoutsHint: 'The counters are kept in the database (`security.lockout.persist`): a restart does not lift a lockout and other processes on the same database see it. Only active lockouts are listed.', lockKind: 'Kind', lockKey: 'Key', lockFails: 'Attempts', lockLeft: 'Left, s', lockNone: 'No active lockouts', lockLift: 'Lift', lockKinds: { pair: 'name + address', user: 'name', ip: 'address', mfa: 'second factor' }, lockLifted: 'Lockout lifted',
    forceOut: 'Sign out of all sessions', requireChange: 'Require a new password at the next sign-in', removeUser: 'Remove account',
    modeAnon: 'Anonymize (the record stays for the audit trail)', modeDel: 'Delete completely', confirmBox: 'I confirm', back: 'Back to the list',
    tempTitle: 'Temporary password', tempShown: 'Shown once and stored nowhere. Hand it to the user in a safe way: they must choose a new one when signing in.',
    accountCreated: 'Account created', sessionsClosed: 'Sessions closed', mailSent: 'A reset link was sent to', password: 'Password',
    e_NOT_FOUND: 'User not found', e_CONFLICT: 'Another administrator has changed this account. The page is reloaded, please repeat the change', e_USERNAME_INVALID: 'Username: 3-64 characters, letters, digits and . _ @ -', e_USERNAME_TAKEN: 'That username is taken',
    e_EMAIL_INVALID: 'Not a valid e-mail address', e_EMAIL_TAKEN: 'That e-mail belongs to another account', e_ROLE_INVALID: 'Role not allowed',
    e_LAST_ADMIN: 'This is the last active administrator', e_SELF: 'This cannot be done to your own account',
    e_EMAIL_UNAVAILABLE: 'E-mail is not configured', e_NO_EMAIL: 'This user has no e-mail address', e_EMAIL_FAILED: 'The message could not be sent',
    e_ACCOUNT_DISABLED: 'The account is disabled', e_CONFIRM: 'Confirmation required', e_FORBIDDEN: 'This action is switched off',
    health: 'Health', hStatus: 'Status', hDb: 'Database', hUptime: 'Uptime', hOk: 'ok', hBad: 'problem', doctor: 'Diagnostics (doctor)',
    runDoctor: 'Run diagnostics', supportBundle: 'Support bundle', supportBundleHint: 'An archive for a bug report: environment, diagnostics, migrations; no data, no secrets.', doctorNever: 'Diagnostics have not run yet: they check the environment, database, storage, security, certificate and mail.', doctorAt: 'Ran at',
    sOk: 'ok', sWarn: 'warning', sFail: 'failed', category: 'Section', check1: 'Check', result: 'Result', updCount: 'Packages that can be updated', updHint: 'Update command (run it by hand on the server, then restart):', updNone: 'All packages are up to date.', coreUpd: 'Core version', coreUpdAvail: 'A new core version is out', coreUpdCur: 'The latest core version is installed.', coreUpdAhead: 'The installed build is newer than the published one (a development build).', coreUpdUnknown: 'Could not check', coreUpdPlan: 'How to update (nothing is installed by itself: a person runs the commands)', copy: 'Copy',
  },
};

const human = (n) => { const u = ['B', 'KB', 'MB', 'GB']; let i = 0; let v = Number(n) || 0; while (v >= 1024 && i < 3) { v /= 1024; i++; } return `${i ? v.toFixed(1) : v} ${u[i]}`; };

/** x.y.z compare on the numeric part only: >0 when a is newer than b. */
export function compareVersions(a, b) {
  const p = (v) => String(v).replace(/^[^\d]*/, '').split(/[.+-]/).slice(0, 3).map((x) => Number(x) || 0);
  const [x, y] = [p(a), p(b)];
  for (let i = 0; i < 3; i++) if ((x[i] ?? 0) !== (y[i] ?? 0)) return (x[i] ?? 0) - (y[i] ?? 0);
  return 0;
}

export function readDependencies({ packageJsonPath, nodeModulesDir }) {
  const pkg = JSON.parse(readFileSync(packageJsonPath, 'utf8'));
  const bases = [].concat(nodeModulesDir ?? path.join(path.dirname(packageJsonPath), 'node_modules'));
  return Object.entries(pkg.dependencies ?? {}).map(([name, range]) => {
    let installed = null;
    let license = null;
    const f = bases.map((b) => path.join(b, name, 'package.json')).find((x) => existsSync(x));
    if (f) {
      try { const j = JSON.parse(readFileSync(f, 'utf8')); installed = j.version ?? null; license = typeof j.license === 'string' ? j.license : j.license?.type ?? null; } catch { /* unreadable */ }
    }
    return { name, range, installed, license };
  });
}

const VERSION_RE = /^\d+\.\d+\.\d+(?:[-+][0-9A-Za-z.-]+)?$/;

export async function checkLatest(names, { fetchFn = globalThis.fetch, timeoutMs = 10000, concurrency = 5, errors = {} } = {}) {
  const out = {};
  const queue = [...names];
  async function worker() {
    while (queue.length) {
      const name = queue.shift();
      try {
        const r = await fetchFn(`https://registry.npmjs.org/${name.replaceAll('/', '%2F')}/latest`, { signal: AbortSignal.timeout(timeoutMs), headers: { accept: 'application/json' } });
        if (!r.ok) errors[name] = `HTTP ${r.status}`;
        const v = r.ok ? (await r.json()).version : null;
        out[name] = typeof v === 'string' && VERSION_RE.test(v) ? v : null; // only a plain semver is shown and offered in the copy-paste command
      } catch (err) { out[name] = null; errors[name] = fetchErrorText(err); }
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, names.length) }, worker));
  return out;
}

/** The "every day at HH:MM" switch shared by the sections that run a job on a schedule (`createScheduleSetting`). */
export function scheduleFormHtml({ l, st, action, locale }) {
  const cron = st.schedule && !st.time ? ` <span class="adm-muted">(${esc(l.schedCron)}: <code>${esc(st.schedule)}</code>)</span>` : '';
  const next = st.nextRun ? `<p class="adm-muted">${esc(l.schedNext)}: ${timeHtml(st.nextRun, locale)}</p>` : `<p class="adm-muted">${esc(l.schedOffNow)}</p>`;
  return `<form method="post" action="${action}" style="display:flex;flex-wrap:wrap;align-items:center;gap:.5rem .75rem;margin:.75rem 0"><label><input type="checkbox" name="enabled" value="1"${st.enabled ? ' checked' : ''}> ${esc(l.schedEvery)}</label><label>${esc(l.schedAt)} <input class="adm-input" type="time" name="time" value="${esc(st.time ?? '')}" style="height:2.2rem;box-sizing:border-box"></label><span class="adm-muted">${esc(l.schedTz)}</span>${cron}<button class="adm-btn" type="submit">${esc(l.schedSave)}</button></form>${next}`;
}

/**
 * "Storage" page: where backups, the audit trail and logs go, which place is another host, how far the audit copy is behind,
 * configuration mistakes, and a "check the connection" button per place. Viewing and checking only: the places themselves are
 * changed in the configuration file (an admin page that could redirect the copies would be a gift to whoever takes the login).
 */
export function mountStorageSection({ app, db, guard, page: render, basePath, localeOf, texts = {}, storage, stepUp = [] }) {
  const p = `${basePath}/storage`;
  const yesNo = (l, v) => esc(v ? l.stYes : l.stNo);
  const streamName = (l, s) => ({ backup: l.stBackup, 'audit-archive': l.stAuditArchive, 'audit-offsite': l.stAuditOffsite, logs: l.stLogs }[s] ?? s);
  async function body(req, result = null, testedId = '') {
    const l = pickTexts(L, texts['admin-ops'], localeOf(req), 'admin-ops');
    const reg = storage.registry();
    const flows = `<div class="adm-card" style="margin-bottom:1rem"><h2>${esc(l.stFlows)}</h2><table class="adm-table"><thead><tr><th>${esc(l.stStream)}</th><th>${esc(l.stPlacesCol)}</th><th>${esc(l.stOffHost)}</th></tr></thead><tbody>${
      reg.flows.map((f) => `<tr><td>${esc(streamName(l, f.stream))}</td><td>${f.places.length ? f.places.map(esc).join(', ') : `<span class="adm-muted">${esc(f.note === 'switched off' ? l.stOff : l.stNone)}</span>`}</td><td>${f.places.length ? yesNo(l, f.offHost) : '—'}</td></tr>`).join('')}</tbody></table></div>`;
    const places = `<div class="adm-card" style="margin-bottom:1rem"><h2>${esc(l.stPlaces)}</h2>${reg.targets.length === 0 ? `<p class="adm-muted">${esc(l.stNoPlaces)}</p>` : `<table class="adm-table"><thead><tr><th>ID</th><th>${esc(l.stKind)}</th><th>${esc(l.stWhere)}</th><th></th><th>${esc(l.stUsedBy)}</th><th></th></tr></thead><tbody>${
      reg.targets.map((t) => `<tr><td>${esc(t.id)}</td><td>${esc(t.type)}</td><td>${esc(t.where)}</td><td>${esc(t.remote ? l.stRemote : l.stLocal)}</td><td>${t.usedBy.map((s) => esc(streamName(l, s))).join(', ') || '—'}</td><td><form method="post" action="${p}/test"><input type="hidden" name="id" value="${esc(t.id)}"><button class="adm-btn" type="submit">${esc(l.stTest)}</button></form></td></tr>`).join('')}</tbody></table>`}<p class="adm-muted">${esc(l.stEditHint)}</p></div>`;
    let off;
    if (storage.offsite) {
      let st; try { st = await storage.offsite.status(); } catch { st = null; }
      off = `<div class="adm-card" style="margin-bottom:1rem"><h2>${esc(l.stOffsite)}</h2>${st && st.targets.length ? `<table class="adm-table"><thead><tr><th>ID</th><th>${esc(l.stUpTo)}</th><th>${esc(l.stBehind)}</th><th>${esc(l.lastOk)}</th><th>${esc(l.lastError)}</th></tr></thead><tbody>${
        st.targets.map((t) => `<tr><td>${esc(t.id)}</td><td>${esc(t.lastId)}</td><td>${esc(t.behind)}</td><td>${t.lastOkAt ? timeHtml(t.lastOkAt, localeOf(req)) : esc(l.stNever)}</td><td>${esc(t.lastError ?? '')}</td></tr>`).join('')}</tbody></table>` : `<p class="adm-muted">${esc(l.stNoOffsite)}</p>`}</div>`;
    } else off = `<div class="adm-card" style="margin-bottom:1rem"><h2>${esc(l.stOffsite)}</h2><p class="adm-muted">${esc(l.stNoOffsite)}</p></div>`;
    const issues = reg.issues.length ? `<div class="adm-card" role="alert" style="margin-bottom:1rem;border-left:4px solid var(--adm-danger,#b42318)"><h2>${esc(l.stIssues)}</h2><ul>${reg.issues.map((i) => `<li>${esc(i)}</li>`).join('')}</ul></div>` : '';
    const stepName = (s) => ({ connect: l.stepConnect, write: l.stepWrite, list: l.stepList, read: l.stepRead, delete: l.stepDelete, find: l.stepFind }[s] ?? s);
    const res = result ? `<div class="adm-card" role="status" style="margin-bottom:1rem"><h2>${esc(l.stTesting)}: ${esc(testedId)} — ${esc(result.ok ? l.stPassed : l.stFailed)}</h2><table class="adm-table"><tbody>${result.steps.map((s) => `<tr><td>${esc(stepName(s.name))}</td><td>${esc(s.ok ? l.stPassed : l.stFailed)}</td><td>${esc(s.ms)} ms</td><td>${esc(s.error ?? '')}</td></tr>`).join('')}</tbody></table></div>` : '';
    const link = (href, text) => `<a href="${href}" target="_blank" rel="noopener noreferrer">${esc(text)}</a>`;
    const kinds = new Set(reg.targets.map((t) => t.type));
    const tools = kinds.has('rclone') ? `<div class="adm-card" style="margin-bottom:1rem"><h2>${esc(l.stToolsTitle)}</h2>${kinds.has('rclone') ? `<p>${esc(l.stRcloneHint)}</p><ul><li>${link('https://rclone.org/install/', l.stRcloneInstall)}</li><li>${link('https://github.com/rclone/rclone', l.stRcloneRepo)}</li><li>${link('https://rclone.org/commands/rclone_config/', l.stRcloneDocs)}</li></ul><p class="adm-muted">${esc(l.stRcloneUse)}</p>` : ''}</div>` : '';
    return { l, html: `${res}${issues}${flows}${places}${tools}${off}` };
  }
  app.get(p, ...guard, async (req, res) => {
    const { l, html } = await body(req);
    await render(req, res, { active: p, title: l.storage, bodyHtml: html });
  });
  app.post(`${p}/test`, ...guard, ...stepUp, async (req, res, next) => {
    try {
      const form = await readForm(req);
      const id = String(form.id ?? '');
      let result;
      try { result = await storage.test(id); } catch (err) { result = { ok: false, steps: [{ name: 'connect', ok: false, ms: 0, error: String(err?.message ?? err).slice(0, 300) }] }; }
      await logAsync(db, { ...contextFromRequest(req), action: 'admin.storage.test', entity: 'storage', meta: { target: id.slice(0, 64), ok: result.ok }, result: result.ok ? 'success' : 'failure' });
      const { l, html } = await body(req, result, id);
      await render(req, res, { active: p, title: l.storage, bodyHtml: html });
    } catch (err) { next(err); }
  });
}

export function mountBackupsSection({ app, db, guard, page: render, basePath, localeOf, texts = {}, backups, stepUp = [] }) {
  const p = `${basePath}/backups`;
  app.get(p, ...guard, async (req, res) => {
    const l = pickTexts(L, texts['admin-ops'], localeOf(req), 'admin-ops');
    let list;
    try { list = await backups.list(); } catch { list = []; }
    const msg = req.query?.msg === 'ok' ? `<div class="adm-toast">${esc(req.query.e === 'VERIFIED' ? l.verified : l.done)}</div>` : req.query?.msg === 'bad' ? `<div class="adm-toast" style="border-left-color:var(--adm-danger)">${esc((l[`eb_${String(req.query.e ?? '')}`] ?? l[`e_${String(req.query.e ?? '')}`] ?? l.bad))}</div>` : '';
    const rows = list.filter((b) => b.file).map((b) => `<tr><td>${esc(b.destinationId ?? '')}</td><td>${esc(b.file)}</td><td>${esc(human(b.sizeBytes))}</td><td>${timeHtml(b.createdAt, localeOf(req))}</td>${backups.verify ? `<td>${b.path && b.supported !== false ? `<form method="post" action="${p}/verify" style="margin:0"><input type="hidden" name="file" value="${esc(b.path)}"><button class="adm-btn" type="submit">${esc(l.verify)}</button></form>` : ''}</td>` : ''}</tr>`).join('') || emptyRow(backups.verify ? 5 : 4, l.emptyBackups);
    const auto = backups.schedule ? `<div class="adm-card" style="margin-bottom:1rem"><h2>${esc(l.backupAuto)}</h2><p class="adm-muted">${esc(l.backupAutoHint)}</p>${scheduleFormHtml({ l, st: backups.schedule.get(), action: `${p}/schedule`, locale: localeOf(req) })}${backups.info ? `<p class="adm-muted">${esc(l.backupRetention)}: <strong>${esc(backups.info.retentionDays ?? '—')}</strong>${backups.info.destinations?.length ? ` · ${esc(l.backupDest)}: ${esc(backups.info.destinations.join(', '))}` : ''}</p>` : ''}</div>` : '';
    await render(req, res, { active: p, title: l.backups, bodyHtml: `${msg}${auto}${backups.run ? `<form method="post" action="${p}/run" style="margin-bottom:1rem"><button class="adm-btn primary" type="submit">${esc(l.run)}</button></form>` : ''}<div class="adm-card"><table class="adm-table"><thead><tr><th>${esc(l.dest)}</th><th>${esc(l.file)}</th><th>${esc(l.size)}</th><th>${esc(l.date)}</th>${backups.verify ? '<th></th>' : ''}</tr></thead><tbody>${rows}</tbody></table></div>` });
  });
  if (backups.schedule) {
    app.post(`${p}/schedule`, ...guard, ...stepUp, async (req, res, next) => {
      try {
        const form = await readForm(req);
        const state = backups.schedule.set({ enabled: form.enabled === '1', time: String(form.time ?? '').trim() || undefined });
        await logAsync(db, { ...contextFromRequest(req), action: 'admin.backup.schedule', entity: 'backup', meta: { enabled: state.enabled, schedule: state.schedule } });
        res.redirect(303, `${p}?msg=ok`);
      } catch (err) {
        if (err?.code === 'TIME_INVALID') return res.redirect(303, `${p}?msg=bad&e=TIME_INVALID`);
        return next(err);
      }
    });
  }
  if (backups.verify) {
    app.post(`${p}/verify`, ...guard, ...stepUp, async (req, res) => {
      const form = await readForm(req);
      const file = String(form.file ?? '');
      let known;
      try { known = (await backups.list()).some((b) => b.supported !== false && b.path === file); } catch { known = false; }
      if (!known) return res.redirect(303, `${p}?msg=bad&e=NOT_FOUND`); // never open a path the list did not hand out
      let result;
      try { result = await backups.verify(file); } catch (err) { result = { ok: false, message: String(err?.message ?? err) }; }
      await logAsync(db, { ...contextFromRequest(req), action: 'admin.backup.verify', entity: 'backup', meta: { file: file.split(/[\\/]/).pop(), message: String(result?.message ?? '').slice(0, 200) }, result: result?.ok ? 'success' : 'failure' });
      res.redirect(303, result?.ok ? `${p}?msg=ok&e=VERIFIED` : `${p}?msg=bad&e=VERIFY_FAILED`);
    });
  }
  if (backups.run) {
    app.post(`${p}/run`, ...guard, ...stepUp, async (req, res) => {
      try {
        await backups.run();
        await logAsync(db, { ...contextFromRequest(req), action: 'admin.backup.run', entity: 'backup' });
        res.redirect(303, `${p}?msg=ok`);
      } catch { res.redirect(303, `${p}?msg=bad`); }
    });
  }
}

export function mountLogsSection({ app, db, guard, page: render, basePath, localeOf, texts = {}, logDestination, stepUp = [] }) {
  const p = `${basePath}/logs`;
  const view = async (req, res, results = null) => {
    const l = pickTexts(L, texts['admin-ops'], localeOf(req), 'admin-ops');
    const stats = logDestination?.stats?.() ?? [];
    const info = logDestination?.describe?.() ?? [];
    const status = (s) => (s.queued > 0 && s.failures > 0 && s.lastError ? ['danger', l.stFailing] : s.dropped > 0 ? ['warn', l.stLosing] : ['ok', l.stOk]);
    const pg = pageParams(req);
    const rows = stats.slice(pg.offset, pg.offset + pg.size).map((s, k) => {
      const d = info[pg.offset + k] ?? {};
      const [cls, label] = status(s);
      const filter = `${d.streams ? d.streams.join(', ') : l.allStreams}${d.minLevel ? ` · ≥ ${d.minLevel}` : ''}`;
      return `<tr><td>${esc(s.type)}</td><td>${esc(d.target ?? '')}</td><td>${esc(filter)}</td><td><span class="adm-badge ${cls}">${esc(label)}</span></td><td>${esc(s.sent)}</td><td>${esc(s.dropped)}</td><td>${esc(s.spilled)}</td><td>${esc(s.queued)}</td><td>${esc(s.failures)}</td><td>${s.lastSuccessAt ? timeHtml(s.lastSuccessAt, localeOf(req)) : esc(l.unknown)}</td><td>${esc(s.lastError ?? '')}</td></tr>`;
    }).join('');
    const table = `<div class="adm-card"><table class="adm-table"><thead><tr><th>${esc(l.sink)}</th><th>${esc(l.target)}</th><th>${esc(l.filter)}</th><th>${esc(l.state)}</th><th>${esc(l.sent)}</th><th>${esc(l.dropped)}</th><th>${esc(l.spilled)}</th><th>${esc(l.queued)}</th><th>${esc(l.failures)}</th><th>${esc(l.lastOk)}</th><th>${esc(l.lastError)}</th></tr></thead><tbody>${rows}</tbody></table></div>${pagerFor({ req, res, path: p, name: 'logs', page: pg.page, size: pg.size, count: Math.min(pg.size, Math.max(0, stats.length - pg.offset)), total: stats.length, locale: localeOf(req) })}`;
    const resultCard = results
      ? `<div class="adm-card" style="margin-bottom:1rem"><h2>${esc(l.testResult)}</h2><table class="adm-table"><tbody>${results.map((r) => `<tr><td>${esc(r.type)}</td><td>${esc(r.target)}</td><td><span class="adm-badge ${r.ok ? 'ok' : 'danger'}">${esc(r.ok ? l.testOk : l.testFail)}</span></td><td>${esc(r.error ?? '')}</td></tr>`).join('')}</tbody></table></div>`
      : '';
    const testForm = logDestination?.test ? `<div class="adm-card" style="margin-bottom:1rem"><p class="adm-muted">${esc(l.testHint)}</p><form method="post" action="${p}/test"><button class="adm-btn" type="submit">${esc(l.testRun)}</button></form></div>` : '';
    const store = logDestination?.limits;
    const files = info.filter((d) => d.file);
    let limitsCard = '';
    if (store && files.length > 0) {
      const over = await store.all();
      const note = req.query?.msg === 'saved' ? l.limSaved : req.query?.msg === 'restored' ? l.limRestored : req.query?.msg === 'bad' ? l.limBad : '';
      const num = (name, value) => `<input class="adm-input" style="width:6rem" type="number" min="0" name="${name}" value="${esc(value)}" required>`;
      const forms = files.map((d) => {
        const o = over[d.file.path] ?? {};
        const eff = { ...d.file, ...o };
        const changed = Object.keys(o).length > 0;
        return `<tr><td>${esc(d.file.path)}<br><span class="adm-muted">${esc(changed ? l.limChanged : l.limDefault)}</span></td><td colspan="5"><form method="post" action="${p}/limits" style="display:flex;gap:.5rem;flex-wrap:wrap;align-items:end"><input type="hidden" name="file" value="${esc(d.file.path)}"><label>${esc(l.limMb)} ${num('maxMb', Math.round(eff.maxBytes / 1048576))}</label><label>${esc(l.limKeep)} ${num('keep', eff.keep)}</label><label>${esc(l.limRotate)} ${num('rotateDays', eff.rotateDays)}</label><label>${esc(l.limAge)} ${num('maxAgeDays', eff.maxAgeDays)}</label><button class="adm-btn" type="submit">${esc(l.limSave)}</button></form>${changed ? `<form method="post" action="${p}/limits/reset" style="margin-top:.5rem"><input type="hidden" name="file" value="${esc(d.file.path)}"><button class="adm-btn secondary" type="submit">${esc(l.limReset)}</button></form>` : ''}</td></tr>`;
      }).join('');
      limitsCard = `<div class="adm-card" style="margin-bottom:1rem"><h2>${esc(l.limTitle)}</h2>${note ? `<div class="adm-toast">${esc(note)}</div>` : ''}<p class="adm-muted">${esc(l.limHint)}</p><table class="adm-table"><tbody>${forms}</tbody></table></div>`;
    }
    await render(req, res, { active: p, title: l.logs, bodyHtml: stats.length ? `${resultCard}${testForm}${limitsCard}${table}<p class="adm-muted">${esc(l.sinksHint)}</p>` : `<div class="adm-card"><p class="adm-muted">${esc(l.noSinks)}</p></div>` });
  };
  app.get(p, ...guard, async (req, res) => await view(req, res));

  if (logDestination?.limits) {
    const known = (file) => logDestination.describe().some((d) => d.file && d.file.path === file); // only files the configuration names
    app.post(`${p}/limits`, ...guard, ...stepUp, async (req, res) => {
      const form = await readForm(req);
      const file = String(form.file ?? '');
      if (!known(file)) return res.redirect(303, `${p}?msg=bad`);
      try {
        const input = { maxBytes: Number(form.maxMb) * 1048576, keep: form.keep, rotateDays: form.rotateDays, maxAgeDays: form.maxAgeDays };
        if (![form.maxMb, form.keep, form.rotateDays, form.maxAgeDays].every((v) => v !== undefined && String(v).trim() !== '')) throw new LogLimitsError('BAD_VALUE');
        const before = (await logDestination.limits.all())[file] ?? null;
        const after = await logDestination.limits.set(file, input);
        if (db) await logAsync(db, { ...contextFromRequest(req), action: 'admin.logs.limits', entity: 'logs', entityId: file, meta: { file, before, after } });
        res.redirect(303, `${p}?msg=saved`);
      } catch (err) {
        if (!(err instanceof LogLimitsError)) throw err;
        res.redirect(303, `${p}?msg=bad`);
      }
    });
    app.post(`${p}/limits/reset`, ...guard, ...stepUp, async (req, res) => {
      const form = await readForm(req);
      const file = String(form.file ?? '');
      if (!known(file)) return res.redirect(303, `${p}?msg=bad`);
      await logDestination.limits.reset(file);
      if (db) await logAsync(db, { ...contextFromRequest(req), action: 'admin.logs.limits.reset', entity: 'logs', entityId: file, meta: { file } });
      res.redirect(303, `${p}?msg=restored`);
    });
  }

  if (logDestination?.test) {
    app.post(`${p}/test`, ...guard, ...stepUp, async (req, res) => {
      const results = await logDestination.test();
      if (db) await logAsync(db, { ...contextFromRequest(req), action: 'admin.logs.test', entity: 'logs', meta: { sinks: results.length, failed: results.filter((r) => !r.ok).length }, result: results.every((r) => r.ok) ? 'success' : 'failure' });
      await view(req, res, results);
    });
  }
}

export function mountAboutSection({ app, db, guard, page: render, basePath, localeOf, texts = {}, about, stepUp = [] }) {
  const p = `${basePath}/about`;
  let deps = [];
  try { deps = readDependencies(about).map((d) => ({ ...d, group: 'app' })); } catch { deps = []; }
  if (about.coreDependencies !== false) {
    try { deps = deps.concat(readCoreDependencies({ nodeModulesDir: about.nodeModulesDir })); } catch { /* the core's own package.json is optional here */ }
  }
  let latest = null; // { at, versions, errors }
  let coreUpdate = null; // the answer of `checkForUpdate` for the core itself, from the last "check" press
  let doctorReport = null; // { at, report }
  const fetchFn = about.fetchFn;

  const badgeOf = (st, l) => `<span class="adm-badge ${st === 'ok' ? 'ok' : st === 'warn' ? 'warn' : 'danger'}">${esc(st === 'ok' ? l.sOk : st === 'warn' ? l.sWarn : l.sFail)}</span>`;

  function healthCard(l) {
    let h;
    try { h = about.health?.() ?? null; } catch { h = null; }
    if (!h) return '';
    const ok = h.status === 'ok';
    const up = Number.isFinite(h.uptime) ? `${Math.floor(h.uptime / 3600)}h ${Math.floor((h.uptime % 3600) / 60)}m` : l.unknown;
    return `<div class="adm-card" style="margin-top:1rem"><h2>${esc(l.health)}</h2><p><span class="adm-badge ${ok ? 'ok' : 'danger'}">${esc(ok ? l.hOk : l.hBad)}</span> &nbsp; ${esc(l.hDb)}: ${esc(h.database ?? l.unknown)} &nbsp; ${esc(l.hUptime)}: ${esc(up)}</p></div>`;
  }

  function doctorCard(l, locale) {
    if (!about.doctor) return '';
    let body = `<p class="adm-muted">${esc(l.doctorNever)}</p>`;
    if (doctorReport) {
      const rows = localizeDoctor(doctorReport.report, locale).categories.flatMap((c) => c.checks.map((k) => `<tr><td>${esc(c.name)}</td><td>${esc(k.name)}</td><td>${badgeOf(k.status, l)}</td><td>${esc(k.message)}</td></tr>`)).join('');
      const sum = doctorReport.report.summary;
      body = `<p class="adm-muted">${esc(l.doctorAt)}: ${timeHtml(doctorReport.at, locale)} — ${esc(l.sOk)}: ${sum.ok}, ${esc(l.sWarn)}: ${sum.warn}, ${esc(l.sFail)}: ${sum.fail}</p><table class="adm-table"><thead><tr><th>${esc(l.category)}</th><th>${esc(l.check1)}</th><th>${esc(l.status)}</th><th>${esc(l.result)}</th></tr></thead><tbody>${rows}</tbody></table>`;
    }
    const sched = about.doctorSchedule ? scheduleFormHtml({ l, st: about.doctorSchedule.get(), action: `${p}/doctor-schedule`, locale }) : '';
    const bundle = about.supportBundle ? `<form method="post" action="${p}/support-bundle" style="margin-bottom:.75rem"><button class="adm-btn" type="submit">${esc(l.supportBundle)}</button> <span class="adm-muted">${esc(l.supportBundleHint)}</span></form>` : '';
    return `<div class="adm-card" style="margin-top:1rem"><h2>${esc(l.doctor)}</h2><form method="post" action="${p}/doctor" style="margin-bottom:.75rem"><button class="adm-btn primary" type="submit">${esc(l.runDoctor)}</button></form>${bundle}${sched}${body}</div>`;
  }

  app.get(p, ...guard, async (req, res) => {
    const l = pickTexts(L, texts['admin-ops'], localeOf(req), 'admin-ops');
    const outdated = [];
    let coreOutdated = 0;
    const coreNames = [];
    const rowOf = (d) => {
      const lv = latest?.versions?.[d.name];
      const newer = lv && d.installed && compareVersions(lv, d.installed) > 0;
      if (newer && d.group === 'app') outdated.push(`${d.name}@${lv}`);
      if (newer && d.group === 'core') { coreOutdated += 1; coreNames.push(d.name); }
      const badge = lv === undefined ? '' : (lv === null && /^(file|link|workspace):/.test(String(d.range ?? d.required ?? ''))) ? `<span class="adm-badge">${esc(l.localPkg)}</span>` : lv === null ? `<span class="adm-badge warn" title="${esc(latest?.errors?.[d.name] ?? '')}">${esc(l.offline)}</span>` : newer ? `<span class="adm-badge warn">${esc(l.upd)}</span>` : `<span class="adm-badge ok">${esc(l.ok)}</span>`;
      const tags = `${d.peer ? ` <span class="adm-muted">${esc(l.peerTag)}</span>` : ''}${d.optional ? ` <span class="adm-muted">${esc(l.optTag)}</span>` : ''}`;
      const inst = d.installed ?? (d.optional ? l.unknown : `<span class="adm-badge warn">${esc(l.notInstalled)}</span>`);
      const why = d.group === 'core' ? `<td>${esc(DEPENDENCY_PURPOSE[d.name]?.[locale === 'en' ? 'en' : 'ru'] ?? '')}</td>` : '';
      return `<tr><td>${esc(d.name)}${tags}</td>${why}<td>${esc(d.range)}</td><td>${d.installed ? esc(d.installed) : inst}</td><td>${esc(lv ?? '')}</td><td>${badge}</td><td>${esc(d.license ?? l.unknown)}</td></tr>`;
    };
    const table = (group, title) => {
      const list = deps.filter((d) => d.group === group);
      if (!list.length) return '';
      const rows = list.map(rowOf).join('');
      return `<h3 style="margin:1rem 0 .5rem">${esc(title)}</h3><table class="adm-table"><thead><tr><th>${esc(l.pkg)}</th>${group === 'core' ? `<th>${esc(l.purpose)}</th>` : ''}<th>${esc(l.range)}</th><th>${esc(l.installed)}</th><th>${esc(l.latest)}</th><th>${esc(l.depState)}</th><th>${esc(l.license)}</th></tr></thead><tbody>${rows}</tbody></table>`;
    };
    const locale = localeOf(req);
    const tables = `${table('app', l.groupApp)}${table('core', l.groupCore)}`;
    const upd = latest
      ? ((outdated.length || coreOutdated)
        ? `${outdated.length ? `<p>${esc(l.updCount)}: <strong>${outdated.length}</strong></p><p class="adm-muted">${esc(l.updHint)}</p><pre>npm install ${esc(outdated.join(' '))}</pre>` : ''}${coreOutdated ? `<p>${esc(l.updCount)} (${esc(l.groupCore)}): <strong>${coreOutdated}</strong></p><p class="adm-muted">${esc(l.coreUpdHint)}</p><pre>npm update ${esc(coreNames.join(' '))}</pre>` : ''}`
        : `<p class="adm-muted">${esc(l.updNone)}</p>`)
      : '';
    const coreCard = (() => {
      if (!coreUpdate) return '';
      const u = coreUpdate;
      if (u.status === 'unknown') return `<p class="adm-muted">${esc(l.coreUpd)}: ${esc(l.coreUpdUnknown)} (${esc(u.error ?? '')})</p>`;
      if (u.status === 'current') return `<p class="adm-muted">${esc(l.coreUpd)} ${esc(u.current)}: ${esc(l.coreUpdCur)}</p>`;
      if (u.status === 'ahead') return `<p class="adm-muted">${esc(l.coreUpd)} ${esc(u.current)}: ${esc(l.coreUpdAhead)}</p>`;
      const steps = updatePlan(u, { cli: about.cliPrefix ?? 'npm run cli --', lang: String(localeOf(req)).startsWith('en') ? 'en' : 'ru' })
        .map((st) => `<li>${esc(st.title)}${st.command ? `<br><code>${esc(st.command)}</code>` : ''}${st.note ? `<br><span class="adm-muted">${esc(st.note)}</span>` : ''}</li>`).join('');
      return `<p><strong>${esc(l.coreUpdAvail)}: ${esc(u.current)} &rarr; ${esc(u.latest)}</strong> (${esc(u.kind)}) <a href="${esc(u.url)}" rel="noopener noreferrer" target="_blank">${esc(u.url)}</a></p><p class="adm-muted">${esc(l.coreUpdPlan)}</p><ol>${steps}</ol>`;
    })();
    const info = [[l.app, `${about.appName ?? ''} ${about.appVersion ?? ''}`.trim() || l.unknown], [l.core, about.coreVersion ?? CORE_VERSION ?? l.unknown], [l.node, process.version], [l.platform, `${process.platform} ${process.arch}`]]
      .map(([k, v]) => `<div class="adm-card"><h2>${esc(k)}</h2><div class="adm-stat" style="font-size:1.2rem">${esc(v)}</div></div>`).join('');
    const toast = req.query?.msg === 'ok' ? `<div class="adm-toast">${esc(l.done)}</div>` : req.query?.msg === 'bad' ? `<div class="adm-toast" style="border-left-color:var(--adm-danger)">${esc(l[`e_${String(req.query.e ?? '')}`] ?? l.bad)}</div>` : '';
    await render(req, res, { active: p, title: l.about, bodyHtml: `${toast}<div class="adm-grid">${info}</div>${healthCard(l)}${doctorCard(l, localeOf(req))}<div class="adm-card" style="margin-top:1rem"><h2>${esc(l.deps)}</h2><form method="post" action="${p}/check" style="margin-bottom:.75rem"><button class="adm-btn primary" type="submit">${esc(l.check)}</button>${latest ? ` <span class="adm-muted">${esc(l.checked)}: ${timeHtml(latest.at, localeOf(req))}</span>` : ''}</form>${coreCard}${upd}${tables}</div>` });
  });

  app.post(`${p}/check`, ...guard, ...stepUp, async (req, res) => {
    await readForm(req); // drain
    const errors = {};
    latest = { at: new Date().toISOString(), versions: await checkLatest([...new Set(deps.map((d) => d.name))], { fetchFn, errors }), errors };
    coreUpdate = await checkForUpdate({ name: '@das-forge/core', current: about.coreVersion ?? CORE_VERSION ?? '', fetchFn });
    await logAsync(db, { ...contextFromRequest(req), action: 'admin.about.check-updates', entity: 'system' });
    res.redirect(303, p);
  });

  if (about.doctorSchedule) {
    app.post(`${p}/doctor-schedule`, ...guard, ...stepUp, async (req, res, next) => {
      try {
        const form = await readForm(req);
        const state = about.doctorSchedule.set({ enabled: form.enabled === '1', time: String(form.time ?? '').trim() || undefined });
        await logAsync(db, { ...contextFromRequest(req), action: 'admin.doctor.schedule', entity: 'system', meta: { enabled: state.enabled, schedule: state.schedule } });
        res.redirect(303, `${p}?msg=ok`);
      } catch (err) {
        if (err?.code === 'TIME_INVALID') return res.redirect(303, `${p}?msg=bad&e=TIME_INVALID`);
        return next(err);
      }
    });
  }

  if (about.supportBundle) {
    // One archive for a bug report (same content as the `support-bundle` command); a POST because it is audited.
    app.post(`${p}/support-bundle`, ...guard, ...stepUp, async (req, res, next) => {
      try {
        await readForm(req);
        const { entries, problems } = await about.supportBundle();
        const buf = await supportBundleBuffer(entries);
        await logAsync(db, { ...contextFromRequest(req), action: 'admin.support_bundle.create', entity: 'support-bundle', meta: { problems: problems.length, bytes: buf.length } });
        res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': `attachment; filename="support-bundle-${new Date().toISOString().slice(0, 10)}.zip"`, 'Cache-Control': 'no-store' });
        res.send(buf);
      } catch (err) { next(err); }
    });
  }

  if (about.doctor) {
    app.post(`${p}/doctor`, ...guard, ...stepUp, async (req, res) => {
      await readForm(req);
      let report;
      try { report = await about.doctor(); } catch (err) { report = { categories: [{ name: 'doctor', checks: [{ name: 'run', status: 'fail', message: String(err?.message ?? err) }] }], summary: { ok: 0, warn: 0, fail: 1 } }; }
      doctorReport = { at: new Date().toISOString(), report };
      await logAsync(db, { ...contextFromRequest(req), action: 'admin.about.doctor', entity: 'system' });
      res.redirect(303, p);
    });
  }
}

export { L as OPS_TEXTS };
