<#
.SYNOPSIS
  Проверка нового релиза DAS-Forge на Windows: всё по порядку, логи собираются в один архив для отправки.

.DESCRIPTION
  1. Берёт новый пакет (zip или папку), кладёт в рабочую папку (node_modules сохраняется, остальное заменяется).
  2. Прогоняет: lock:check, npm ci, audit-signatures (подписи пакетов), axe, браузер Playwright, lint, typecheck, test, test:e2e.
  3. Каждый шаг пишет свой лог в logs\NN-имя.txt, итог — в logs\summary.txt.
  4. Упаковывает логи в release-logs-<версия>-<дата>.zip и открывает папку с ним.

.EXAMPLE
  powershell -ExecutionPolicy Bypass -File .\scripts\release-check.ps1 -Package C:\Users\me\Downloads\das-forge-core-0.1.429.zip

.EXAMPLE
  .\scripts\release-check.ps1                 # возьмёт самый свежий das-forge-core-*.zip из «Загрузок»
  .\scripts\release-check.ps1 -SkipE2E        # без браузерных тестов
  .\scripts\release-check.ps1 -Here           # проверить проект, в котором лежит скрипт, ничего не распаковывая
#>
[CmdletBinding()]
param(
  [string]$Package,                                   # zip или папка с новым релизом
  [string]$Work = (Join-Path $HOME 'forge-check'),    # где держать распакованный проект
  [switch]$Here,                                      # не распаковывать: проверить текущий проект
  [switch]$SkipE2E,
  [switch]$SkipAxe,
  [switch]$KeepGoing                                  # не останавливаться, если npm ci упал
)
$ErrorActionPreference = 'Stop'
$env:NO_COLOR = '1'
cmd /c 'chcp 65001 > nul'; [Console]::OutputEncoding = [System.Text.Encoding]::UTF8  # русские буквы в логах

function Say($t, $c = 'Cyan') { Write-Host "`n=== $t ===" -ForegroundColor $c }

# --- 1. откуда берём проект ---
if ($Here) {
  $root = Split-Path $PSScriptRoot -Parent
} else {
  if (-not $Package) {
    $dl = Join-Path $HOME 'Downloads'
    $latest = Get-ChildItem $dl -Filter 'das-forge-core-*.zip' -ErrorAction SilentlyContinue | Sort-Object LastWriteTime -Descending | Select-Object -First 1
    if (-not $latest) { throw "Не указан -Package и в $dl нет das-forge-core-*.zip" }
    $Package = $latest.FullName
  }
  Say "Беру пакет: $Package"
  $root = Join-Path $Work 'project'
  New-Item -ItemType Directory -Force -Path $root | Out-Null
  # старые файлы убираем (кроме node_modules и логов), чтобы удалённые в релизе файлы не остались
  Get-ChildItem $root -Force | Where-Object { $_.Name -notin 'node_modules' } | Remove-Item -Recurse -Force
  if (Test-Path -LiteralPath $Package -PathType Container) {
    Copy-Item (Join-Path $Package '*') $root -Recurse -Force -Exclude 'node_modules'
  } else {
    $tmp = Join-Path $Work 'unpack'
    if (Test-Path $tmp) { Remove-Item $tmp -Recurse -Force }
    Expand-Archive -LiteralPath $Package -DestinationPath $tmp -Force
    $inner = Get-ChildItem $tmp -Force
    if ($inner.Count -eq 1 -and $inner[0].PSIsContainer) { $inner = Get-ChildItem $inner[0].FullName -Force }  # zip с одной папкой внутри
    $inner | ForEach-Object { Copy-Item $_.FullName $root -Recurse -Force }
    Remove-Item $tmp -Recurse -Force
  }
}
if (-not (Test-Path (Join-Path $root 'package.json'))) { throw "В $root нет package.json — это не корень проекта." }
Set-Location $root

$version = (Get-Content (Join-Path $root 'packages\core\package.json') -Raw | ConvertFrom-Json).version
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$logs = Join-Path $root 'logs'
if (Test-Path $logs) { Remove-Item $logs -Recurse -Force }
New-Item -ItemType Directory -Force -Path $logs | Out-Null
Say "Версия $version, проект: $root"

# --- 2. шаги ---
$results = New-Object System.Collections.Generic.List[object]
$n = 0
function Step([string]$name, [string]$command, [switch]$Fatal) {
  $script:n++
  $file = Join-Path $logs ('{0:00}-{1}.txt' -f $script:n, $name)
  Say "$($script:n). $name  ($command)"
  $t0 = Get-Date
  Set-Content -LiteralPath $file -Value "> $command`r`n" -Encoding UTF8
  # cmd сам склеивает stderr со stdout: в PowerShell 5.1 это надёжнее, чем 2>&1
  cmd /c "$command 2>&1" | ForEach-Object { Write-Host $_; Add-Content -LiteralPath $file -Value $_ -Encoding UTF8 }
  $code = $LASTEXITCODE
  $sec = [int]((Get-Date) - $t0).TotalSeconds
  Add-Content -LiteralPath $file -Value "`r`n[exit code $code, $sec s]" -Encoding UTF8
  $results.Add([pscustomobject]@{ N = $script:n; Step = $name; Code = $code; Seconds = $sec })
  if ($code -ne 0) { Write-Host "ОШИБКА в шаге «$name» (код $code)" -ForegroundColor Red }
  return $code
}

$stop = $false
Step 'lock-check' 'npm run lock:check' | Out-Null
if ((Step 'npm-ci' 'npm ci') -ne 0 -and -not $KeepGoing) { $stop = $true }
if (-not $stop) {
  Step 'audit-signatures' 'npm audit signatures' | Out-Null   # подписи и происхождение установленных пакетов по данным реестра; нужна сеть
  if (-not $SkipAxe) { Step 'axe' 'npm install --no-save @axe-core/playwright' | Out-Null }
  if (-not $SkipE2E) { Step 'playwright-browser' 'npx playwright install chromium' | Out-Null }
  Step 'lint' 'npm run lint' | Out-Null
  Step 'typecheck' 'npm run typecheck' | Out-Null
  Step 'test' 'npm test' | Out-Null
  if (-not $SkipE2E) { Step 'e2e' 'npm run test:e2e' | Out-Null }
} else {
  Write-Host 'npm ci не прошёл — остальные шаги пропущены (повтори с -KeepGoing, чтобы всё равно запустить).' -ForegroundColor Yellow
}

# --- 3. сводка ---
$sum = Join-Path $logs 'summary.txt'
$lines = @(
  "DAS-Forge $version, проверка $stamp",
  "Node: $(node -v)   npm: $(npm -v)   Windows: $([Environment]::OSVersion.Version)",
  "Проект: $root", ''
)
foreach ($r in $results) { $lines += ('{0,2}. {1,-20} {2}  ({3} с)' -f $r.N, $r.Step, $(if ($r.Code -eq 0) { 'OK' } else { "ОШИБКА ($($r.Code))" }), $r.Seconds) }
$lines | Set-Content -LiteralPath $sum -Encoding UTF8

# playwright кладёт отчёты о падениях сюда — маленькие текстовые файлы приложим
$pwDir = Join-Path $root 'examples\workshop\test-results'
if (Test-Path $pwDir) {
  Get-ChildItem $pwDir -Recurse -File -Include *.md, *.txt, *.json | Where-Object Length -lt 200KB | ForEach-Object {
    $dest = Join-Path $logs ('e2e-results\' + $_.FullName.Substring($pwDir.Length).TrimStart('\'))
    New-Item -ItemType Directory -Force -Path (Split-Path $dest) | Out-Null
    Copy-Item $_.FullName $dest
  }
}

# --- 4. архив ---
$zip = Join-Path (Split-Path $root -Parent) "release-logs-$version-$stamp.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $logs '*') -DestinationPath $zip
Say 'Итог' 'Green'
Get-Content $sum | ForEach-Object { Write-Host $_ }
Write-Host "`nАрхив с логами для отправки: $zip" -ForegroundColor Green
Start-Process explorer.exe "/select,`"$zip`""
if (($results | Where-Object Code -ne 0)) { exit 1 }
