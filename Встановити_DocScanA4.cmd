@echo off
chcp 65001 >nul
powershell -NoProfile -ExecutionPolicy Bypass -Command "irm https://raw.githubusercontent.com/AndriyLemishka/DocScanA4/main/install.ps1 | iex"
echo.
echo Тепер у Chrome відкрий chrome://extensions, увімкни "Режим розробника",
echo натисни "Завантажити розпаковане" і встав шлях (Ctrl + V).
pause
