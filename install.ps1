$ErrorActionPreference = 'Stop'

$repoUrl = 'https://github.com/AndriyLemishka/DocScanA4'
$zipUrl  = "$repoUrl/archive/refs/heads/main.zip"
$baseDir = Join-Path $env:LOCALAPPDATA 'DocScanA4'
$extDir  = Join-Path $baseDir 'extension'

Write-Host '=== DocScan A4 — Встановлення / Оновлення ===' -ForegroundColor Cyan

if (Get-Command git -ErrorAction SilentlyContinue) {
    if (Test-Path (Join-Path $baseDir '.git')) {
        Write-Host 'Оновлюю розширення через git pull...' -ForegroundColor Yellow
        git -C $baseDir pull origin main
    } else {
        if (Test-Path $baseDir) { Remove-Item -Recurse -Force $baseDir }
        Write-Host 'Завантажую репозиторій через git clone...' -ForegroundColor Yellow
        git clone --depth 1 "$repoUrl.git" $baseDir
    }
} else {
    Write-Host 'Git не знайдено — завантажую архів з GitHub...' -ForegroundColor Yellow
    $tmpZip = Join-Path $env:TEMP 'DocScanA4.zip'
    $tmpExtract = Join-Path $env:TEMP 'DocScanA4_extract'
    Invoke-WebRequest -Uri $zipUrl -OutFile $tmpZip -UseBasicParsing
    if (Test-Path $tmpExtract) { Remove-Item -Recurse -Force $tmpExtract }
    Expand-Archive -Path $tmpZip -DestinationPath $tmpExtract -Force
    if (Test-Path $baseDir) { Remove-Item -Recurse -Force $baseDir }
    Move-Item (Join-Path $tmpExtract 'DocScanA4-main') $baseDir
    Remove-Item -Force $tmpZip -ErrorAction SilentlyContinue
    Remove-Item -Recurse -Force $tmpExtract -ErrorAction SilentlyContinue
}

if (-not (Test-Path (Join-Path $extDir 'manifest.json'))) {
    throw "Не знайдено manifest.json у $extDir"
}

Set-Clipboard -Value $extDir

# Create Desktop shortcut Оновити_DocScanA4.cmd
$desktop = [Environment]::GetFolderPath('Desktop')
$cmdPath = Join-Path $desktop 'Оновити_DocScanA4.cmd'
$cmdBody = "@echo off`r`npowershell -NoProfile -ExecutionPolicy Bypass -Command `"irm https://raw.githubusercontent.com/AndriyLemishka/DocScanA4/main/install.ps1 | iex`"`r`npause`r`n"
Set-Content -Path $cmdPath -Value $cmdBody -Encoding ASCII

Write-Host ''
Write-Host 'Готово! Шлях до розширення скопійовано в буфер обміну:' -ForegroundColor Green
Write-Host "  $extDir" -ForegroundColor White
Write-Host "Створено ярлик оновлення: $cmdPath" -ForegroundColor Green
Write-Host ''
Write-Host 'Подальші кроки в Google Chrome:' -ForegroundColor Cyan
Write-Host '  1. Відкрий chrome://extensions та увімкни "Режим розробника"'
Write-Host '  2. Натисни "Завантажити розпаковане" (або значок ↻ Оновлення, якщо вже встановлено)'
Write-Host '  3. Встав шлях (Ctrl+V) і натисни Вибрати папку'
