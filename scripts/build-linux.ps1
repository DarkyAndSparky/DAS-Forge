<#
.SYNOPSIS
  Собирает «Linux-версию» проекта с готовыми node_modules и режет на части до 29 МБ — для отправки Claude.

.DESCRIPTION
  Нужен Docker Desktop. В контейнере node:26 проект копируется без Windows-овых node_modules,
  ставится заново (npm ci) уже под Linux, упаковывается в tar.gz и режется на части.
  Результат: папка linux-bundle\ рядом с папкой проекта, с файлами das-linux-<версия>.tar.gz.001, .002, … и sha256.txt.
  Отправь все эти файлы. Claude склеит их командой: cat das-linux-*.tar.gz.0* | tar xzf -

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\build-linux.ps1
  .\scripts\build-linux.ps1 -Image node:26-bookworm -PartMB 25
#>
[CmdletBinding()]
param(
  [string]$Image = 'node:26-bookworm-slim',
  [int]$PartMB = 29,
  [string]$Out
)
$ErrorActionPreference = 'Stop'
$root = Split-Path $PSScriptRoot -Parent
if (-not (Test-Path (Join-Path $root 'package.json'))) { throw "В $root нет package.json." }
if (-not (Get-Command docker -ErrorAction SilentlyContinue)) { throw 'Docker не найден: установи Docker Desktop и запусти его.' }
if (-not $Out) { $Out = Join-Path (Split-Path $root -Parent) 'linux-bundle' }
$version = (Get-Content (Join-Path $root 'packages\core\package.json') -Raw | ConvertFrom-Json).version
New-Item -ItemType Directory -Force -Path $Out | Out-Null
Get-ChildItem $Out -Filter 'das-linux-*' -ErrorAction SilentlyContinue | Remove-Item -Force
$name = "das-linux-$version.tar.gz"

# Внутри контейнера: копия без node_modules и linux-bundle → npm ci → axe → tar.gz → части → sha256
$inner = @(
  'set -e',
  'mkdir /app',
  'tar --exclude=node_modules --anchored --exclude=./logs -C /src -cf - . | tar -C /app -xf -',
  'cd /app',
  'npm ci',
  'npm install --no-save @axe-core/playwright',
  "tar czf /tmp/$name .",
  "split -b ${PartMB}m -d -a 3 --numeric-suffixes=1 /tmp/$name /out/$name.",
  'cd /out && sha256sum das-linux-* > sha256.txt',
  'ls -l /out'
) -join ' && '
$inner = $inner -replace '^set -e && ', 'set -e; '

Write-Host "Собираю Linux-версию $version в контейнере $Image (несколько минут, нужен интернет)..." -ForegroundColor Cyan
docker run --rm -v "${root}:/src:ro" -v "${Out}:/out" $Image bash -c $inner
if ($LASTEXITCODE -ne 0) { throw "Сборка в Docker завершилась с ошибкой (код $LASTEXITCODE)." }

Write-Host "`nГотово. Отправь Claude все файлы из папки:" -ForegroundColor Green
Get-ChildItem $Out | ForEach-Object { Write-Host ('  {0}  ({1:N1} МБ)' -f $_.Name, ($_.Length / 1MB)) }
Start-Process explorer.exe $Out
