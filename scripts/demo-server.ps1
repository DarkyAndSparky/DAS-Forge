<#
.SYNOPSIS
  Запускает пробный сервер (workshop) на этом компьютере, чтобы проверить клиент Tauri.

.DESCRIPTION
  Данные пробного сервера лежат отдельно (~\forge-check\demo), проект не пачкается. При первом запуске создаётся администратор,
  временный пароль печатается в этом окне. Сервер слушает https://127.0.0.1:9002 с самоподписанным сертификатом
  (браузер предупредит - это нормально для пробы; клиент собирайте с -InsecureDev, см. tauri-check.ps1).
  Остановить сервер: Ctrl+C.

.EXAMPLE
  .\scripts\demo-server.ps1            # запустить (при первом запуске поставит зависимости)
  .\scripts\demo-server.ps1 -Reset     # начать с чистой базой (старые данные пробного сервера удаляются)
#>
[CmdletBinding()]
param([switch]$Reset, [int]$Port = 9002, [string]$Data = (Join-Path $HOME 'forge-check\demo'))
$ErrorActionPreference = 'Stop'
cmd /c 'chcp 65001 > nul'; [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
function Say($t, $c = 'Cyan') { Write-Host "`n=== $t ===" -ForegroundColor $c }

$root = Split-Path $PSScriptRoot -Parent
if (-not (Test-Path (Join-Path $root 'examples\workshop\package.json'))) { throw "В $root нет examples\workshop - запускай скрипт из папки scripts распакованного релиза." }
Set-Location $root

if ($Reset -and (Test-Path $Data)) { Remove-Item $Data -Recurse -Force; Write-Host "Старые данные пробного сервера удалены: $Data" }
New-Item -ItemType Directory -Force -Path $Data | Out-Null

if (-not (Test-Path (Join-Path $root 'node_modules'))) {
  Say 'Ставлю зависимости (npm ci), один раз'
  cmd /c 'npm ci 2>&1' | ForEach-Object { Write-Host $_ }
  if ($LASTEXITCODE -ne 0) { throw 'npm ci завершился с ошибкой.' }
}

$firstRun = -not (Test-Path (Join-Path $Data 'workshop.db'))
$env:DAS_DB_FILE = Join-Path $Data 'workshop.db'
$env:DAS_HOST = '127.0.0.1'
$env:DAS_PORT = "$Port"
$env:DAS_SESSION_SECRET = 'demo-only-session-secret-0123456789abcdef'
$env:DAS_BOOTSTRAP_PRINT = 'true'     # печатать временный пароль администратора в это окно

Say 'Пробный сервер' 'Green'
Write-Host "Адрес:   https://127.0.0.1:$Port   (сертификат самоподписанный: в браузере «Дополнительно» - «Перейти»)"
Write-Host "Данные:  $Data"
if ($firstRun) { Write-Host 'Первый запуск: ниже будет логин и ВРЕМЕННЫЙ ПАРОЛЬ администратора. Войдите в браузере, смените пароль.' -ForegroundColor Yellow }
else { Write-Host 'База уже есть: пароль администратора прежний (забыли - запустите с -Reset).' -ForegroundColor Yellow }
Write-Host @'

Что дальше:
  1. В браузере откройте /login, войдите, смените временный пароль.
  2. Админка (/admin) -> раздел «Устройства» -> создать код сопряжения для администратора.
  3. В клиенте (собранном с -InsecureDev) введите адрес сервера и код.
Остановить сервер: Ctrl+C.
'@

Set-Location (Join-Path $root 'examples\workshop')
$null = Start-Job { Start-Sleep -Seconds 8; Start-Process "https://127.0.0.1:$using:Port/login" }
cmd /c 'npm start 2>&1' | ForEach-Object { Write-Host $_ }
