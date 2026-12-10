<#
.SYNOPSIS
  Тесты в чистом Linux-контейнере (Docker Desktop). Лог сохраняется, чтобы его можно было отправить.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\docker-test.ps1               # все тесты
  .\scripts\docker-test.ps1 -Core                                                  # только пакет core
  .\scripts\docker-test.ps1 -Postgres                                              # тесты db-postgres на одноразовом PostgreSQL в Docker
  .\scripts\docker-test.ps1 -Mariadb                                               # тесты db-mariadb на одноразовом MariaDB в Docker (в т.ч. живой тест)
#>
[CmdletBinding()]
param([switch]$Core, [switch]$Postgres, [switch]$Mariadb, [string]$Image)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
Set-Location $root
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker не найден: установи Docker Desktop и запусти его.' }
$extra = @()
if ($Core) { $extra += '--core' }
if ($Postgres) { $extra += '--postgres' }
if ($Mariadb) { $extra += '--mariadb' }
if ($Image) { $extra += '--image'; $extra += $Image }
New-Item -ItemType Directory -Force -Path (Join-Path $root 'logs') | Out-Null
$log = Join-Path $root ('logs\docker-test{0}-{1}.txt' -f $(if ($Postgres) { '-postgres' } elseif ($Mariadb) { '-mariadb' } elseif ($Core) { '-core' } else { '' }), (Get-Date -Format 'yyyyMMdd-HHmm'))
$env:NO_COLOR = '1'
cmd /c 'chcp 65001 > nul'; [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
$cmd = 'node scripts/docker-test.mjs ' + ($extra -join ' ')
cmd /c "$cmd 2>&1" | ForEach-Object { Write-Host $_; Add-Content -LiteralPath $log -Value $_ -Encoding UTF8 }
$code = $LASTEXITCODE
Write-Host ''
if ($code -eq 0) { Write-Host 'ГОТОВО: тесты в Docker прошли.' -ForegroundColor Green }
else { Write-Host "Есть ошибки (код $code)." -ForegroundColor Red }
Write-Host "Лог: $log"
if ($Mariadb) { Write-Host 'Проверь, что в логе у live.test.js нет слова "skipped": значит, тест шёл на настоящем MariaDB.' }
if ($Postgres) { Write-Host 'Проверь, что в логе нет слова "skipped" у core, admin, copy, tenancy-store, entities-migrate, more.' }
exit $code
