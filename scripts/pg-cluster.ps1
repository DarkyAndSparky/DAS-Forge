# Проверка «несколько процессов на одной базе» на настоящем PostgreSQL: всё делает сам.
# Что проверяется (packages/db-postgres/test/cluster.test.js): один ведущий из нескольких, подхват при обрыве соединения ведущего,
# обмен событиями между процессами (NOTIFY/LISTEN), три отдельных процесса Node и kill -9 ведущего.
# Два режима:
#   .\scripts\pg-cluster.ps1         — на установленном у тебя PostgreSQL (спросит порт и пароль);
#   .\scripts\pg-cluster.ps1 -Docker — PostgreSQL поднимается во временном контейнере Docker (образ postgres, образ node не нужен), потом удаляется.
# Запуск из корня проекта (или откуда угодно), в PowerShell:
#   powershell -ExecutionPolicy Bypass -File .\scripts\pg-cluster.ps1
[CmdletBinding()]
param([switch]$Docker, [string]$PgImage = 'postgres:17-alpine', [int]$DockerPort = 55432)
$ErrorActionPreference = 'Stop'
$env:NO_COLOR = '1'
cmd /c 'chcp 65001 > nul'; [Console]::OutputEncoding = [System.Text.Encoding]::UTF8  # русские буквы в логах
$root = if (Test-Path (Join-Path $PSScriptRoot 'package.json')) { $PSScriptRoot } else { Split-Path $PSScriptRoot -Parent }
Set-Location $root
if (-not (Test-Path .\package.json)) { throw 'Не нашёл корень проекта (package.json).' }

function Step($t) { Write-Host "`n=== $t ===" -ForegroundColor Cyan }

if ($Docker) {
  Step 'Docker: поднимаю временный PostgreSQL'
  if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker не найден: запусти Docker Desktop (или обойдись без -Docker).' }
  $name = 'das-forge-pg-cluster'
  cmd /c "docker rm -f $name > nul 2>&1"
  # образ тянем с повторами: сеть бывает нестабильной (TLS handshake timeout)
  $found = cmd /c "docker image inspect $PgImage > nul 2>&1 && echo yes"
  $have = (($found | Out-String).Trim() -eq 'yes')   # пустой вывод (образа нет) — это не ошибка
  for ($i = 1; -not $have -and $i -le 4; $i++) {
    Write-Host "Скачиваю $PgImage (попытка $i из 4)..."
    cmd /c "docker pull $PgImage 2>&1" | ForEach-Object { Write-Host $_ }
    $have = ($LASTEXITCODE -eq 0)
    if (-not $have) { Start-Sleep -Seconds (5 * $i) }
  }
  if (-not $have) { throw "Не удалось скачать ${PgImage}: проверь интернет/VPN и что Docker Desktop вошёл в систему." }
  cmd /c "docker run -d --rm --name $name -e POSTGRES_PASSWORD=dastest -e POSTGRES_DB=dastest -p 127.0.0.1:${DockerPort}:5432 $PgImage 2>&1" | ForEach-Object { Write-Host $_ }
  if ($LASTEXITCODE -ne 0) { throw "Контейнер не запустился (порт $DockerPort занят? тогда -DockerPort 55433)." }
  $ready = $false
  for ($i = 0; $i -lt 60 -and -not $ready; $i++) {
    cmd /c "docker exec $name pg_isready -U postgres -d dastest > nul 2>&1"
    $ready = ($LASTEXITCODE -eq 0)
    if (-not $ready) { Start-Sleep -Seconds 1 }
  }
  if (-not $ready) { cmd /c "docker rm -f $name > nul 2>&1"; throw 'PostgreSQL в контейнере не стал готов за 60 секунд.' }
  Start-Sleep -Seconds 2   # pg_isready отвечает чуть раньше, чем принимает подключения с паролем
  $port = "$DockerPort"; $plain = 'dastest'
} else {
  # 1. Найти psql
  Step 'Ищу PostgreSQL'
  $psql = $null
  $cmd = Get-Command psql.exe -ErrorAction SilentlyContinue
  if ($cmd) { $psql = $cmd.Source }
  if (-not $psql) {
    $found = Get-ChildItem 'C:\Program Files\PostgreSQL\*\bin\psql.exe' -ErrorAction SilentlyContinue | Sort-Object FullName -Descending | Select-Object -First 1
    if ($found) { $psql = $found.FullName }
  }
  if (-not $psql) { throw 'psql.exe не найден. Проверь, что PostgreSQL установлен (обычно C:\Program Files\PostgreSQL\19).' }
  Write-Host "Нашёл: $psql"

  # 2. Пароль и порт
  Step 'Доступ к PostgreSQL'
  $port = Read-Host 'Порт PostgreSQL (Enter = 5432)'
  if (-not $port) { $port = '5432' }
  $sec = Read-Host 'Пароль пользователя postgres (символы не видны)' -AsSecureString
  $plain = [Runtime.InteropServices.Marshal]::PtrToStringBSTR([Runtime.InteropServices.Marshal]::SecureStringToBSTR($sec))
  $env:PGPASSWORD = $plain

  # 3. Пустая база dastest
  Step 'Создаю пустую базу dastest (старая dastest будет стёрта)'
  & $psql -U postgres -h 127.0.0.1 -p $port -d postgres -v ON_ERROR_STOP=1 -c "DROP DATABASE IF EXISTS dastest;"
  if ($LASTEXITCODE -ne 0) { throw 'Не удалось подключиться: неверный пароль/порт или служба PostgreSQL не запущена.' }
  & $psql -U postgres -h 127.0.0.1 -p $port -d postgres -v ON_ERROR_STOP=1 -c "CREATE DATABASE dastest;"
  if ($LASTEXITCODE -ne 0) { throw 'Не удалось создать базу dastest.' }
  Remove-Item Env:PGPASSWORD


}

# 4. Зависимости
Step 'Ставлю зависимости проекта (npm ci)'
npm ci
if ($LASTEXITCODE -ne 0) { throw 'npm ci завершился с ошибкой.' }

Step 'Ставлю драйвер pg (в проект не записывается)'
npm install pg --no-save
if ($LASTEXITCODE -ne 0) { throw 'Не удалось поставить pg.' }

# 5. Тесты
Step 'Запускаю проверку кластера (несколько секунд)'
$enc = [Uri]::EscapeDataString($plain)
$url = "postgres://postgres:$enc@127.0.0.1:$port/dastest"

$env:DAS_TEST_POSTGRES_URL = $url
New-Item -ItemType Directory -Force -Path (Join-Path $root 'logs') | Out-Null
$log = Join-Path $root 'logs\pg-cluster-result.txt'
Set-Content -LiteralPath $log -Value '' -Encoding UTF8
# как в release-check.ps1: stderr npm склеивается внутри cmd, иначе PowerShell 5.1 принимает «npm notice» за ошибку
cmd /c "npm test --workspace @das-forge/db-postgres -- test/cluster.test.js 2>&1" | ForEach-Object { Write-Host $_; Add-Content -LiteralPath $log -Value $_ -Encoding UTF8 }
$code = $LASTEXITCODE
Remove-Item Env:DAS_TEST_POSTGRES_URL
if ($Docker) { cmd /c "docker rm -f $name > nul 2>&1" }

Write-Host ''
if ($code -eq 0) { Write-Host 'ГОТОВО: кластерные проверки прошли (ведущий один, подхват работает, события доходят).' -ForegroundColor Green }
else { Write-Host 'Есть ошибки. Пришли мне файл logs\pg-cluster-result.txt.' -ForegroundColor Red }
Write-Host "Полный вывод сохранён: $log"
Write-Host 'Проверь, что в выводе "3 passed" и нет слова "skipped".'
