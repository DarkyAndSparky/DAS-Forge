# Тестовые стенды для проверки мест хранения DAS-Forge (Nextcloud по WebDAV, MinIO по S3, rclone поверх них).
# Всё в Docker, порты только на 127.0.0.1, пароли тестовые. Запуск из корня проекта, в PowerShell:
#   .\scripts\stands.ps1 -Up      — поднять стенды, дождаться готовности, записать data\stands\targets.json и rclone.conf
#   .\scripts\stands.ps1 -Check   — проверить каждое место: подключиться, записать, прочитать, удалить (то же, что app storage test)
#   .\scripts\stands.ps1 -Down    — остановить и удалить стенды вместе с данными
# rclone: нужна программа rclone. Скачать: https://rclone.org/downloads/ или в PowerShell: winget install Rclone.Rclone
# (после установки откройте PowerShell заново). Без неё проверка rclone пропускается, остальное работает.
# Проверка rclone «на другую машину»: на другой машине запустите rclone serve webdav <папка> --addr 0.0.0.0:8082 --user u --pass p,
# затем добавьте в targets.json место {"id":"rclone-other","type":"rclone","config":{"remote":"other:"}} и в data\stands\rclone.conf
# remote [other] type = webdav, url = http://<адрес машины>:8082, vendor = other, user = u, pass = (результат: rclone obscure p).
# Сохрани файл с BOM и CRLF (скрипт проверяется тестом scripts).
[CmdletBinding()]
param([switch]$Up, [switch]$Down, [switch]$Check)
$ErrorActionPreference = 'Stop'
$env:NO_COLOR = '1'
cmd /c 'chcp 65001 > nul'; [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$root = if (Test-Path (Join-Path $PSScriptRoot 'package.json')) { $PSScriptRoot } else { Split-Path $PSScriptRoot -Parent }
Set-Location $root
if (-not (Test-Path .\package.json)) { throw 'Не нашёл корень проекта (package.json).' }
if (-not ($Up -or $Down -or $Check)) { Write-Host 'Укажи -Up, -Check или -Down (см. начало файла).'; return }
$compose = Join-Path $root 'scripts\stands\docker-compose.yml'
$out = Join-Path $root 'data\stands'
$ncUser = 'admin'; $ncPass = 'stand-admin-pass-1'; $ncBase = 'http://127.0.0.1:8081'
function Step($t) { Write-Host "`n=== $t ===" -ForegroundColor Cyan }
function NeedDocker { if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker не найден: запусти Docker Desktop (https://www.docker.com/products/docker-desktop/).' } }

if ($Down) {
  Step 'Останавливаю стенды'
  NeedDocker
  cmd /c "docker compose -f `"$compose`" down -v 2>&1" | ForEach-Object { Write-Host $_ }
  if (Test-Path $out) { Remove-Item -Recurse -Force $out }
  Write-Host 'Готово.'
  return
}

if ($Up) {
  Step 'Поднимаю стенды (первый раз образы качаются несколько минут)'
  NeedDocker
  cmd /c "docker compose -f `"$compose`" up -d 2>&1" | ForEach-Object { Write-Host $_ }
  if ($LASTEXITCODE -ne 0) { throw 'docker compose не поднялся: смотри сообщения выше.' }

  Step 'Жду Nextcloud (первая установка занимает 1-3 минуты)'
  $ready = $false
  for ($i = 1; $i -le 60 -and -not $ready; $i++) {
    try { $st = Invoke-RestMethod -Uri "$ncBase/status.php" -TimeoutSec 5; $ready = ($st.installed -eq $true) } catch { }
    if (-not $ready) { Start-Sleep -Seconds 5 }
  }
  if (-not $ready) { throw 'Nextcloud не поднялся за 5 минут: docker compose -f scripts\stands\docker-compose.yml logs nextcloud' }
  $cred = New-Object System.Management.Automation.PSCredential($ncUser, (ConvertTo-SecureString $ncPass -AsPlainText -Force))
  $dav = "$ncBase/remote.php/dav/files/$ncUser"
  try { Invoke-WebRequest -Uri "$dav/das" -Method MKCOL -Credential $cred -AllowUnencryptedAuthentication -UseBasicParsing | Out-Null } catch { Write-Host 'Папка das уже есть (или создаётся): продолжаю.' }

  New-Item -ItemType Directory -Force $out | Out-Null
  $targets = @(
    @{ id = 'nextcloud'; type = 'webdav'; config = @{ url = $dav; remotePath = 'das'; username = $ncUser; password = 'env:STAND_NC_PASSWORD'; allowHttp = $true; allowUnencrypted = $true } },
    @{ id = 'minio'; type = 's3'; config = @{ endpoint = 'http://127.0.0.1:9100'; bucket = 'das-backups'; accessKeyId = 'env:STAND_MINIO_KEY'; secretAccessKey = 'env:STAND_MINIO_SECRET'; allowHttp = $true; allowUnencrypted = $true } }
  )
  $conf = Join-Path $out 'rclone.conf'
  $rclone = Get-Command rclone -ErrorAction SilentlyContinue
  if ($rclone) {
    $obscured = (& rclone obscure $ncPass).Trim()
    $lines = @('[nc]', 'type = webdav', "url = $dav", 'vendor = nextcloud', "user = $ncUser", "pass = $obscured", '',
      '[minio]', 'type = s3', 'provider = Minio', 'access_key_id = standminio', 'secret_access_key = stand-minio-pass-1', 'endpoint = http://127.0.0.1:9100', '')
    [System.IO.File]::WriteAllText($conf, ($lines -join "`n"), (New-Object System.Text.UTF8Encoding($false)))
    $targets += @{ id = 'rclone-nextcloud'; type = 'rclone'; config = @{ remote = 'nc:das'; allowUnencrypted = $true } }
    $targets += @{ id = 'rclone-minio'; type = 'rclone'; config = @{ remote = 'minio:das-backups'; allowUnencrypted = $true } }
  } else {
    Write-Host 'rclone не найден: проверка rclone пропущена. Установи: winget install Rclone.Rclone (https://rclone.org/downloads/) и запусти -Up ещё раз.' -ForegroundColor Yellow
  }
  $json = $targets | ConvertTo-Json -Depth 6
  if ($targets.Count -eq 1) { $json = "[$json]" }
  [System.IO.File]::WriteAllText((Join-Path $out 'targets.json'), $json, (New-Object System.Text.UTF8Encoding($false)))
  Write-Host "Стенды готовы. Места записаны в $out\targets.json. Дальше: .\scripts\stands.ps1 -Check"
  Write-Host "Nextcloud в браузере: $ncBase  (логин $ncUser, пароль $ncPass)"
  Write-Host 'MinIO: S3 http://127.0.0.1:9100, ключ standminio / stand-minio-pass-1.'
}

if ($Check) {
  Step 'Проверяю места хранения'
  if (-not (Test-Path (Join-Path $out 'targets.json'))) { throw 'Нет data\stands\targets.json: сначала .\scripts\stands.ps1 -Up' }
  $env:STAND_NC_PASSWORD = $ncPass
  $env:STAND_MINIO_KEY = 'standminio'
  $env:STAND_MINIO_SECRET = 'stand-minio-pass-1'
  $env:RCLONE_CONFIG = Join-Path $out 'rclone.conf'
  New-Item -ItemType Directory -Force (Join-Path $root 'logs') | Out-Null
  $log = Join-Path $root 'logs\stands-result.txt'
  node .\scripts\stands-check.mjs 2>&1 | Tee-Object -FilePath $log
  $code = $LASTEXITCODE
  Write-Host ''
  if ($code -eq 0) { Write-Host 'ГОТОВО: все места работают.' -ForegroundColor Green } else { Write-Host "Есть сбои. Пришли мне файл $log." -ForegroundColor Red }
  exit $code
}
