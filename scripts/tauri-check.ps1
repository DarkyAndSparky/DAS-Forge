<#
.SYNOPSIS
  Сборка и проверка клиента на Tauri (templates\client) на Windows: проверка среды, сборка, запуск, скриншот, логи в один архив.

.DESCRIPTION
  1. Смотрит, чего не хватает для сборки (Node, Rust, сборочные инструменты Visual Studio, WebView2) и при -Install ставит через winget.
  2. Копирует templates\client в рабочую папку (старая сборка там остаётся, поэтому повторные запуски быстрее).
  3. Проверяет файлы интерфейса и настройки (синтаксис JS, JSON), делает значок-заглушку, если значков нет.
  4. cargo check, cargo fmt и cargo clippy (последние два — только замечания), затем tauri build.
  5. Запускает собранное приложение на несколько секунд, проверяет, что оно живо, и снимает скриншот окна.
  6. Каждый шаг пишет свой лог в logs\NN-имя.txt, итог — в logs\summary.txt; всё упаковывается в tauri-logs-<версия>-<дата>.zip.

.EXAMPLE
  .\scripts\tauri-check.ps1                                  # проверка среды, сборка без установщика, запуск, скриншот
  .\scripts\tauri-check.ps1 -Install                         # сначала предложит поставить недостающее (winget)
  .\scripts\tauri-check.ps1 -Server http://localhost:3000    # разрешить клиенту обращаться к этому серверу (в рабочей копии)
  .\scripts\tauri-check.ps1 -Server https://127.0.0.1:9002 -InsecureDev   # проверка с workshop на этом же компьютере (самоподписанный сертификат)
  .\scripts\tauri-check.ps1 -CleanAfter                    # после сборки удалить кэш сборки (~2 ГБ), оставить только готовое
  .\scripts\tauri-check.ps1 -Bundle                          # ещё и установщики (msi/exe)
  .\scripts\tauri-check.ps1 -DebugBuild -NoRun               # быстрая отладочная сборка, без запуска
  .\scripts\tauri-check.ps1 -Android                         # попытка собрать APK (нужны Android Studio, NDK, Java)
#>
[CmdletBinding()]
param(
  [string]$Project,                                  # папка клиента; по умолчанию templates\client этого релиза
  [string]$Work = (Join-Path $HOME 'forge-check\client'),
  [string]$Server,                                   # адрес сервера для разрешения запросов: http://localhost:3000 или https://forge.example.com
  [switch]$Install,                                  # предложить поставить недостающее через winget
  [switch]$Bundle,                                   # собрать и установщики
  [switch]$DebugBuild,                               # отладочная сборка (быстрее, но больше файл)
  [switch]$NoRun,                                    # не запускать собранное приложение
  [switch]$SkipBuild,                                # только среда, проверки и cargo check
  [switch]$CleanAfter,                               # после сборки удалить target (около 2 ГБ): готовый exe уже скопирован в client-out
  [switch]$Clean,                                    # стереть прошлую сборку (target) перед началом
  [switch]$InsecureDev,                              # ТОЛЬКО для проверки с локальным сервером: принять самоподписанный сертификат (в рабочей копии)
  [switch]$Android,                                  # собрать APK (экспериментально)
  [int]$RunSeconds = 10                              # сколько секунд держать приложение запущенным
)
$ErrorActionPreference = 'Stop'
$env:NO_COLOR = '1'
cmd /c 'chcp 65001 > nul'; [Console]::OutputEncoding = [System.Text.Encoding]::UTF8  # русские буквы в логах

function Say($t, $c = 'Cyan') { Write-Host "`n=== $t ===" -ForegroundColor $c }
function Have($name) { return [bool](Get-Command $name -ErrorAction SilentlyContinue) }

# --- 0. откуда берём клиента ---
$repo = Split-Path $PSScriptRoot -Parent
if (-not $Project) { $Project = Join-Path $repo 'templates\client' }
if (-not (Test-Path (Join-Path $Project 'src-tauri\tauri.conf.json'))) { throw "В $Project нет src-tauri\tauri.conf.json — это не папка клиента." }
$coreJson = Join-Path $repo 'packages\core\package.json'
$version = if (Test-Path $coreJson) { (Get-Content $coreJson -Raw | ConvertFrom-Json).version } else { 'x' }
$stamp = Get-Date -Format 'yyyyMMdd-HHmm'
$logs = Join-Path (Split-Path $Work -Parent) 'tauri-logs'
if (Test-Path $logs) { Remove-Item $logs -Recurse -Force }
New-Item -ItemType Directory -Force -Path $logs, $Work | Out-Null
Say "Клиент: $Project -> рабочая копия: $Work (релиз $version)"

# --- 1. среда ---
Say '1. Проверка среды'
function Find-Msvc {
  $vw = Join-Path ${env:ProgramFiles(x86)} 'Microsoft Visual Studio\Installer\vswhere.exe'
  if (-not (Test-Path $vw)) { return $null }
  $p = & $vw -products '*' -requires Microsoft.VisualStudio.Component.VC.Tools.x86.x64 -property installationPath 2>$null | Select-Object -First 1
  return $p
}
function Find-WebView2 {
  $keys = @('HKLM:\SOFTWARE\WOW6432Node\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'HKLM:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}', 'HKCU:\SOFTWARE\Microsoft\EdgeUpdate\Clients\{F3017226-FE2A-4295-8BDF-00C3A9A7E4C5}')
  foreach ($k in $keys) { if (Test-Path $k) { $v = (Get-ItemProperty $k -ErrorAction SilentlyContinue).pv; if ($v) { return $v } } }
  return $null
}
function Refresh-Path { $env:Path = [Environment]::GetEnvironmentVariable('Path', 'Machine') + ';' + [Environment]::GetEnvironmentVariable('Path', 'User') + ';' + (Join-Path $HOME '.cargo\bin') }
Refresh-Path

$env_ = New-Object System.Collections.Generic.List[object]
function Check($what, $ok, $detail, $fix) { $env_.Add([pscustomobject]@{ What = $what; Ok = [bool]$ok; Detail = $detail; Fix = $fix }) }
Check 'Node.js' (Have node) $(if (Have node) { node -v } else { 'нет' }) 'winget install OpenJS.NodeJS.LTS'
Check 'Rust (rustc)' (Have rustc) $(if (Have rustc) { (rustc -V) } else { 'нет' }) 'winget install Rustlang.Rustup   (потом открой новый PowerShell)'
Check 'Cargo' (Have cargo) $(if (Have cargo) { (cargo -V) } else { 'нет' }) 'ставится вместе с Rust'
$msvc = Find-Msvc
Check 'Visual Studio Build Tools (C++)' $msvc $(if ($msvc) { $msvc } else { 'нет' }) 'winget install Microsoft.VisualStudio.2022.BuildTools --override "--wait --passive --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"'
$wv = Find-WebView2
Check 'WebView2' $wv $(if ($wv) { $wv } else { 'нет (в Windows 11 обычно есть)' }) 'winget install Microsoft.EdgeWebView2Runtime'
$free = [math]::Round((Get-PSDrive -Name ($Work.Substring(0, 1))).Free / 1GB, 1)
Check 'Свободно на диске (нужно от 5 ГБ)' ($free -ge 5) "$free ГБ" 'освободи место'
if ($Android) {
  Check 'ANDROID_HOME' ([bool]$env:ANDROID_HOME) $(if ($env:ANDROID_HOME) { $env:ANDROID_HOME } else { 'не задан' }) 'поставь Android Studio, в SDK Manager — Platform-Tools и NDK'
  Check 'NDK_HOME' ([bool]$env:NDK_HOME) $(if ($env:NDK_HOME) { $env:NDK_HOME } else { 'не задан' }) 'задай NDK_HOME на папку NDK внутри ANDROID_HOME\ndk'
  Check 'JAVA_HOME' ([bool]$env:JAVA_HOME) $(if ($env:JAVA_HOME) { $env:JAVA_HOME } else { 'не задан' }) 'задай JAVA_HOME на JDK из Android Studio (папка jbr)'
}
$missing = @($env_ | Where-Object { -not $_.Ok })
foreach ($e in $env_) { Write-Host ('{0,-40} {1,-4} {2}' -f $e.What, $(if ($e.Ok) { 'OK' } else { 'НЕТ' }), $e.Detail) -ForegroundColor $(if ($e.Ok) { 'Green' } else { 'Yellow' }) }
if ($missing.Count -gt 0 -and $Install) {
  Write-Host "`nНе хватает: $(($missing | ForEach-Object { $_.What }) -join ', ')." -ForegroundColor Yellow
  if (-not (Have winget)) { Write-Host 'winget не найден: поставь недостающее вручную (команды ниже).' -ForegroundColor Yellow }
  else {
    foreach ($m in ($missing | Where-Object { $_.Fix -like 'winget*' })) {
      $ans = Read-Host "Поставить: $($m.What)? ($($m.Fix))  [y/N]"
      if ($ans -match '^(y|д)') { cmd /c "$($m.Fix) --accept-package-agreements --accept-source-agreements" ; Refresh-Path }
    }
  }
}
Refresh-Path
$envFile = Join-Path $logs '00-environment.txt'
$envLines = @($env_ | ForEach-Object { '{0,-40} {1,-4} {2}' -f $_.What, $(if ($_.Ok) { 'OK' } else { 'НЕТ' }), $_.Detail })
$envLines += ''; $envLines += 'Что поставить:'; $envLines += @($env_ | Where-Object { -not $_.Ok } | ForEach-Object { "  $($_.What): $($_.Fix)" })
$envLines | Set-Content -LiteralPath $envFile -Encoding UTF8
$stillMissing = @()
if (-not (Have node)) { $stillMissing += 'Node.js' }
if (-not (Have rustc)) { $stillMissing += 'Rust' }
if (-not (Have cargo)) { $stillMissing += 'Cargo' }
if (-not (Find-Msvc)) { $stillMissing += 'Visual Studio Build Tools (C++)' }

# --- 2. шаги ---
$results = New-Object System.Collections.Generic.List[object]
$n = 0
function Step([string]$name, [string]$command, [string]$dir = $Work, [switch]$Advisory) {
  $script:n++
  $file = Join-Path $logs ('{0:00}-{1}.txt' -f $script:n, $name)
  Say "$($script:n). $name  ($command)"
  $t0 = Get-Date
  Set-Content -LiteralPath $file -Value "> $command`r`n" -Encoding UTF8
  Push-Location $dir
  try { cmd /c "$command 2>&1" | ForEach-Object { Write-Host $_; Add-Content -LiteralPath $file -Value $_ -Encoding UTF8 } } finally { Pop-Location }
  $code = $LASTEXITCODE
  $sec = [int]((Get-Date) - $t0).TotalSeconds
  Add-Content -LiteralPath $file -Value "`r`n[exit code $code, $sec s]" -Encoding UTF8
  $results.Add([pscustomobject]@{ N = $script:n; Step = $name; Code = $code; Seconds = $sec; Advisory = [bool]$Advisory })
  if ($code -ne 0) { Write-Host $(if ($Advisory) { "Замечания в шаге «$name» (не останавливает)" } else { "ОШИБКА в шаге «$name» (код $code)" }) -ForegroundColor $(if ($Advisory) { 'Yellow' } else { 'Red' }) }
  return $code
}
function Note([string]$name, [bool]$ok, [string]$text) {
  $script:n++
  $file = Join-Path $logs ('{0:00}-{1}.txt' -f $script:n, $name)
  Say "$($script:n). $name"
  Set-Content -LiteralPath $file -Value $text -Encoding UTF8
  Write-Host $text
  $results.Add([pscustomobject]@{ N = $script:n; Step = $name; Code = $(if ($ok) { 0 } else { 1 }); Seconds = 0; Advisory = $false })
}

if ($stillMissing.Count -gt 0) {
  Write-Host "`nБез этого не собрать: $($stillMissing -join ', '). Команды установки — в logs\00-environment.txt. Запусти с -Install или поставь вручную." -ForegroundColor Red
  $stop = $true
} else { $stop = $false }

# --- копия клиента ---
if (-not $stop) {
  if ($Clean -and (Test-Path (Join-Path $Work 'src-tauri\target'))) { Remove-Item (Join-Path $Work 'src-tauri\target') -Recurse -Force }
  # target и node_modules остаются: повторная сборка быстрая
  robocopy $Project $Work /E /XD node_modules target gen /XF package-lock.json /NFL /NDL /NJH /NJS /NP | Out-Null
  if ($LASTEXITCODE -ge 8) { throw "robocopy не смог скопировать клиента (код $LASTEXITCODE)" }
  $global:LASTEXITCODE = 0
  if ($Server) {
    $cap = Join-Path $Work 'src-tauri\capabilities\default.json'
    $json = [IO.File]::ReadAllText($cap)
    $url = $Server.TrimEnd('/') + '/*'
    $json = [regex]::Replace($json, '"url":\s*"[^"]*"', ('"url": "' + $url + '"'))
    [IO.File]::WriteAllText($cap, $json, (New-Object System.Text.UTF8Encoding($false)))  # JSON без BOM
    Write-Host "Клиенту разрешён адрес: $url (только в рабочей копии)" -ForegroundColor Green
  }
}

if (-not $stop -and $InsecureDev) {
  if ($Bundle) { Write-Host 'ВНИМАНИЕ: -InsecureDev вместе с -Bundle делает установщик, которому нельзя доверять; не раздавай его.' -ForegroundColor Red }
  $devJs = Join-Path $Work 'ui\dev.js'
  $devText = [IO.File]::ReadAllText($devJs).Replace('__DAS_INSECURE_DEV__ = false', '__DAS_INSECURE_DEV__ = true')
  [IO.File]::WriteAllText($devJs, $devText, (New-Object System.Text.UTF8Encoding($false)))
  $toml = Join-Path $Work 'src-tauri\Cargo.toml'
  $tomlText = [IO.File]::ReadAllText($toml)
  $tomlText = [regex]::Replace($tomlText, 'tauri-plugin-http\s*=\s*"2"', 'tauri-plugin-http = { version = "2", features = ["dangerous-settings"] }')
  [IO.File]::WriteAllText($toml, $tomlText, (New-Object System.Text.UTF8Encoding($false)))
  Write-Host 'Включён -InsecureDev: клиент в рабочей копии примет любой сертификат сервера. Только для проверки.' -ForegroundColor Yellow
}

# --- проверки без сборки ---
if (-not $stop) {
  $bad = New-Object System.Collections.Generic.List[string]
  $report = New-Object System.Collections.Generic.List[string]
  foreach ($f in (Get-ChildItem (Join-Path $Work 'ui') -Filter *.js)) {
    $o = cmd /c "node --check `"$($f.FullName)`" 2>&1"
    if ($LASTEXITCODE -ne 0) { $bad.Add("JS: $($f.Name): $o") } else { $report.Add("JS синтаксис ok: $($f.Name)") }
  }
  foreach ($j in @('src-tauri\tauri.conf.json', 'src-tauri\capabilities\default.json', 'package.json')) {
    try { Get-Content (Join-Path $Work $j) -Raw -Encoding UTF8 | ConvertFrom-Json | Out-Null; $report.Add("JSON ok: $j") } catch { $bad.Add("JSON: ${j}: $($_.Exception.Message)") }
  }
  $html = Get-Content (Join-Path $Work 'ui\index.html') -Raw -Encoding UTF8
  foreach ($m in [regex]::Matches($html, '(?:src|href)="([^"#?]+)"')) {
    $rel = $m.Groups[1].Value
    if ($rel -notmatch '^(https?:|/)') { if (Test-Path (Join-Path $Work "ui\$rel")) { $report.Add("index.html ссылается на ${rel}: файл есть") } else { $bad.Add("index.html ссылается на $rel, а файла нет") } }
  }
  $capText = Get-Content (Join-Path $Work 'src-tauri\capabilities\default.json') -Raw -Encoding UTF8
  if ($capText -match 'forge\.example\.com') { $report.Add('ВНИМАНИЕ: в capabilities\default.json остался адрес-образец forge.example.com; запросы клиента к вашему серверу будут отклонены (задай -Server).') }
  Note 'static-checks' ($bad.Count -eq 0) ((@($report) + @($bad | ForEach-Object { "ОШИБКА $_" })) -join "`r`n")
}

# --- сборка ---
if (-not $stop) {
  if ((Step 'npm-install' 'npm install --no-audit --no-fund') -ne 0) { $stop = $true }
}
if (-not $stop -and -not (Test-Path (Join-Path $Work 'src-tauri\icons\icon.ico'))) {
  # значок-заглушка: Tauri без значков не собирается; свой значок положи как app-icon.png (1024x1024) и запусти `npx tauri icon app-icon.png`
  Add-Type -AssemblyName System.Drawing
  $png = Join-Path $Work 'app-icon.png'
  if (-not (Test-Path $png)) {
    $bmp = New-Object System.Drawing.Bitmap 1024, 1024
    $g = [System.Drawing.Graphics]::FromImage($bmp)
    $g.Clear([System.Drawing.Color]::FromArgb(255, 29, 78, 216))
    $f = New-Object System.Drawing.Font('Segoe UI', 300, [System.Drawing.FontStyle]::Bold, [System.Drawing.GraphicsUnit]::Pixel)
    $fmt = New-Object System.Drawing.StringFormat; $fmt.Alignment = 'Center'; $fmt.LineAlignment = 'Center'
    $g.DrawString('DAS', $f, [System.Drawing.Brushes]::White, (New-Object System.Drawing.RectangleF 0, 0, 1024, 1024), $fmt)
    $g.Dispose(); $bmp.Save($png, [System.Drawing.Imaging.ImageFormat]::Png); $bmp.Dispose()
  }
  if ((Step 'icons' 'npx tauri icon app-icon.png') -ne 0) { $stop = $true }
}
if (-not $stop) {
  $manifest = Join-Path $Work 'src-tauri\Cargo.toml'
  if ((Step 'cargo-check' "cargo check --manifest-path `"$manifest`"") -ne 0) { $stop = $true }
  Step 'cargo-fmt' "cargo fmt --manifest-path `"$manifest`" -- --check" -Advisory | Out-Null
  Step 'cargo-clippy' "cargo clippy --manifest-path `"$manifest`" -- -D warnings" -Advisory | Out-Null
}
$exe = $null
if (-not $stop -and -not $SkipBuild) {
  $cmd = 'npx tauri build'
  if ($DebugBuild) { $cmd += ' --debug' }
  if (-not $Bundle) { $cmd += ' --no-bundle' }
  if ((Step 'tauri-build' $cmd) -ne 0) { $stop = $true }
  else {
    $outDir = Join-Path $Work ('src-tauri\target\' + $(if ($DebugBuild) { 'debug' } else { 'release' }))
    $exe = Get-ChildItem $outDir -Filter 'das-client.exe' -ErrorAction SilentlyContinue | Select-Object -First 1
    if (-not $exe) { $exe = Get-ChildItem $outDir -Filter '*.exe' -ErrorAction SilentlyContinue | Where-Object { $_.Name -notmatch 'build[-_]script' } | Select-Object -First 1 }
    $lines = @()
    if ($exe) { $lines += ('{0}  {1:N1} МБ  sha256 {2}' -f $exe.FullName, ($exe.Length / 1MB), (Get-FileHash $exe.FullName -Algorithm SHA256).Hash) }
    $bund = Join-Path $outDir 'bundle'
    if (Test-Path $bund) { Get-ChildItem $bund -Recurse -Include *.msi, *.exe | ForEach-Object { $lines += ('{0}  {1:N1} МБ  sha256 {2}' -f $_.FullName, ($_.Length / 1MB), (Get-FileHash $_.FullName -Algorithm SHA256).Hash) } }
    Note 'artifacts' ([bool]$exe) ($(if ($lines.Count) { $lines -join "`r`n" } else { 'Собранный exe не найден.' }))
    if ($exe) {
      $out = Join-Path (Split-Path $Work -Parent) 'client-out'
      New-Item -ItemType Directory -Force -Path $out | Out-Null
      Copy-Item $exe.FullName $out -Force
      if (Test-Path $bund) { Get-ChildItem $bund -Recurse -Include *.msi, *.exe | Copy-Item -Destination $out -Force }
      Write-Host "Готовое лежит в: $out" -ForegroundColor Green
    }
  }
}

# --- запуск и скриншот ---
if (-not $stop -and -not $SkipBuild -and -not $NoRun -and $exe) {
  Add-Type -ReferencedAssemblies System.Drawing -TypeDefinition @'
using System;
using System.Drawing;
using System.Drawing.Imaging;
using System.Runtime.InteropServices;
public static class WinShot {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] static extern bool PrintWindow(IntPtr h, IntPtr dc, uint flags);
  public static bool Save(IntPtr h, string path) {
    RECT r; if (!GetWindowRect(h, out r)) return false;
    int w = r.R - r.L, hh = r.B - r.T; if (w <= 0 || hh <= 0) return false;
    using (Bitmap bmp = new Bitmap(w, hh)) {
      using (Graphics g = Graphics.FromImage(bmp)) { IntPtr dc = g.GetHdc(); bool ok = PrintWindow(h, dc, 2); g.ReleaseHdc(dc); if (!ok) return false; }
      bmp.Save(path, ImageFormat.Png);
    }
    return true;
  }
}
'@
  $text = @()
  $ok = $false
  $p = Start-Process -FilePath $exe.FullName -PassThru
  Say "Запускаю $($exe.Name), жду $RunSeconds с"
  Start-Sleep -Seconds $RunSeconds
  $p.Refresh()
  if ($p.HasExited) { $text += "Приложение закрылось само, код $($p.ExitCode). Нужен лог: запусти $($exe.FullName) из PowerShell и посмотри сообщение." }
  else {
    $ok = $true
    $title = $p.MainWindowTitle
    $text += "Приложение живо через $RunSeconds с. Заголовок окна: «$title»."
    $shot = Join-Path $logs 'window.png'
    try { if ([WinShot]::Save($p.MainWindowHandle, $shot)) { $text += 'Скриншот окна: window.png (в архиве).' } else { $text += 'Скриншот снять не удалось.' } } catch { $text += "Скриншот: $($_.Exception.Message)" }
    $kids = @(Get-CimInstance Win32_Process -Filter "ParentProcessId = $($p.Id)" -ErrorAction SilentlyContinue | Where-Object { $_.Name -like 'msedgewebview2*' })
    $text += "Процессов WebView2 у приложения: $($kids.Count) (0 — веб-часть не поднялась)."
    if ($kids.Count -eq 0) { $ok = $false }
    Stop-Process -Id $p.Id -Force -ErrorAction SilentlyContinue
  }
  Note 'run-smoke' $ok ($text -join "`r`n")
}

# --- уборка: кэш сборки Rust (target) занимает ~2 ГБ, а нужен только готовый exe ---
if ($CleanAfter -and $exe -and (Test-Path (Join-Path (Split-Path $Work -Parent) 'client-out'))) {
  $tg = Join-Path $Work 'src-tauri\target'
  if (Test-Path $tg) { Remove-Item $tg -Recurse -Force -ErrorAction SilentlyContinue; Write-Host 'Кэш сборки (target) удалён; готовое лежит в client-out. Следующая сборка будет дольше.' -ForegroundColor Green }
}

# --- Android (по желанию) ---
if (-not $stop -and $Android) {
  Step 'rust-android-targets' 'rustup target add aarch64-linux-android armv7-linux-androideabi i686-linux-android x86_64-linux-android' | Out-Null
  if (-not (Test-Path (Join-Path $Work 'src-tauri\gen\android'))) { Step 'android-init' 'npx tauri android init' | Out-Null }
  Step 'android-build' 'npx tauri android build --apk --debug' | Out-Null
  $apk = Get-ChildItem (Join-Path $Work 'src-tauri\gen\android') -Recurse -Filter *.apk -ErrorAction SilentlyContinue | Select-Object -First 1
  if ($apk) { Copy-Item $apk.FullName (Join-Path (Split-Path $Work -Parent) 'client-out') -Force -ErrorAction SilentlyContinue; Write-Host "APK: $($apk.FullName)" -ForegroundColor Green }
}

# --- сводка ---
$sum = Join-Path $logs 'summary.txt'
$lines = @("DAS-Forge $version, клиент Tauri, проверка $stamp", "Windows: $([Environment]::OSVersion.Version)", '')
$lines += $envLines | Select-Object -First $env_.Count
$lines += ''
foreach ($r in $results) {
  $st = if ($r.Code -eq 0) { 'OK' } elseif ($r.Advisory) { "замечания ($($r.Code))" } else { "ОШИБКА ($($r.Code))" }
  $lines += ('{0,2}. {1,-22} {2}  ({3} с)' -f $r.N, $r.Step, $st, $r.Seconds)
}
$lines | Set-Content -LiteralPath $sum -Encoding UTF8
$zip = Join-Path (Split-Path $Work -Parent) "tauri-logs-$version-$stamp.zip"
if (Test-Path $zip) { Remove-Item $zip -Force }
Compress-Archive -Path (Join-Path $logs '*') -DestinationPath $zip
Say 'Итог' 'Green'
Get-Content $sum | ForEach-Object { Write-Host $_ }
Write-Host "`nАрхив с логами для отправки: $zip" -ForegroundColor Green
Start-Process explorer.exe "/select,`"$zip`""
if (($results | Where-Object { $_.Code -ne 0 -and -not $_.Advisory }) -or $stop) { exit 1 }
